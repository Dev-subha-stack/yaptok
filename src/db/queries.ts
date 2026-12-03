import { and, asc, desc, eq, ilike, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "./index.ts";
import { RpcError, wrapDbError } from "./errors.ts";
import {
  admins,
  commentLikes,
  comments,
  encodeJobs,
  featureFlags,
  follows,
  likes,
  messages,
  notifications,
  profiles,
  reports,
  saves,
  siteSettings,
  users,
  videoViewLog,
  videoViews,
  videos,
} from "./schema.ts";
import { birthdateProblem, normalizeUsername, usernameProblem } from "@/lib/accounts/validation";
import { evaluateFlag, isFlagMode, type Flag } from "@/lib/flags-core";
import { cleanHashtags, VIDEO_TYPES } from "@/lib/upload/rules";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function iso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  return d instanceof Date ? d.toISOString() : String(d);
}

function toAuthorRow(p: typeof profiles.$inferSelect) {
  return {
    id: p.id,
    username: p.username,
    display_name: p.displayName || p.username,
    avatar_url: p.avatarUrl,
    verified: p.verified,
  };
}

async function getSettingValue<T>(key: string, fallback: T): Promise<T> {
  const [row] = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, key))
    .limit(1);
  return (row?.value as T | undefined) ?? fallback;
}

async function isFlagEnabled(key: string, userId: string | null): Promise<boolean> {
  const [row] = await db
    .select()
    .from(featureFlags)
    .where(eq(featureFlags.key, key))
    .limit(1);
  if (!row || !isFlagMode(row.mode)) return false;
  return evaluateFlag({ mode: row.mode, users: row.users ?? [] }, userId);
}

async function requireActiveProfile(userId: string | null) {
  if (!userId) throw new RpcError("not_signed_in");
  const [p] = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
  if (!p) throw new RpcError("not_signed_in");
  if (p.bannedAt) throw new RpcError("banned");
  return p;
}

async function buildVideoCards(
  videoRows: (typeof videos.$inferSelect)[],
  viewerId: string | null,
) {
  if (videoRows.length === 0) return [];
  const ownerIds = [...new Set(videoRows.map((v) => v.ownerId))];
  const videoIds = videoRows.map((v) => v.id);

  const [ownerRows, likeRows, saveRows, followRows] = await Promise.all([
    db.select().from(profiles).where(inArray(profiles.id, ownerIds)),
    viewerId
      ? db
          .select({ videoId: likes.videoId })
          .from(likes)
          .where(and(eq(likes.userId, viewerId), inArray(likes.videoId, videoIds)))
      : Promise.resolve([]),
    viewerId
      ? db
          .select({ videoId: saves.videoId })
          .from(saves)
          .where(and(eq(saves.userId, viewerId), inArray(saves.videoId, videoIds)))
      : Promise.resolve([]),
    viewerId
      ? db
          .select({ followeeId: follows.followeeId })
          .from(follows)
          .where(and(eq(follows.followerId, viewerId), inArray(follows.followeeId, ownerIds)))
      : Promise.resolve([]),
  ]);

  const ownerMap = new Map(ownerRows.map((o) => [o.id, o]));
  const likedSet = new Set(likeRows.map((r) => r.videoId));
  const savedSet = new Set(saveRows.map((r) => r.videoId));
  const followedSet = new Set(followRows.map((r) => r.followeeId));

  return videoRows.flatMap((v) => {
    const owner = ownerMap.get(v.ownerId);
    if (!owner) return [];
    return [
      {
        id: v.id,
        caption: v.caption,
        hashtags: v.hashtags ?? [],
        visibility: v.visibility,
        status: v.status,
        duration_s: v.durationS,
        width: v.width,
        height: v.height,
        hls_key: v.hlsKey,
        thumbnail_url: v.thumbnailUrl,
        like_count: v.likeCount,
        comment_count: v.commentCount,
        view_count: v.viewCount,
        share_count: v.shareCount,
        save_count: v.saveCount,
        published_at: iso(v.publishedAt),
        created_at: iso(v.createdAt) ?? new Date().toISOString(),
        removed: Boolean(v.removedAt),
        author: toAuthorRow(owner),
        liked: likedSet.has(v.id),
        following: followedSet.has(v.ownerId),
        saved: savedSet.has(v.id),
        mine: viewerId !== null && v.ownerId === viewerId,
      },
    ];
  });
}

export async function queryFlags(): Promise<Flag[]> {
  try {
    const rows = await db.select().from(featureFlags).orderBy(asc(featureFlags.key));
    return rows
      .filter((r) => isFlagMode(r.mode))
      .map((r) => ({
        key: r.key,
        label: r.label,
        description: r.description,
        mode: r.mode as Flag["mode"],
        users: r.users ?? [],
        updated_at: iso(r.updatedAt),
      }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function querySettings(): Promise<{ key: string; value: unknown }[]> {
  try {
    return await db
      .select({ key: siteSettings.key, value: siteSettings.value })
      .from(siteSettings)
      .orderBy(asc(siteSettings.sort));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryFeedPage(
  viewerId: string | null,
  opts: { source: "feed_page" | "following_page"; limit?: number; before?: string | null; beforeId?: string | null },
) {
  try {
    const limit = Math.min(Math.max(1, Number(opts.limit) || 8), 30);
    if (opts.source === "following_page") {
      if (!viewerId) return [];
      const followRows = await db
        .select({ followeeId: follows.followeeId })
        .from(follows)
        .where(eq(follows.followerId, viewerId));
      const ids = followRows.map((r) => r.followeeId);
      if (ids.length === 0) return [];

      const conds = [
        inArray(videos.ownerId, ids),
        eq(videos.visibility, "public"),
        eq(videos.status, "ready"),
        isNull(videos.removedAt),
      ];
      if (opts.before) {
        const d = new Date(opts.before);
        if (!Number.isNaN(d.getTime())) conds.push(lt(videos.publishedAt, d));
      }
      const rows = await db
        .select()
        .from(videos)
        .innerJoin(profiles, eq(videos.ownerId, profiles.id))
        .where(and(...conds, isNull(profiles.bannedAt)))
        .orderBy(desc(videos.publishedAt), desc(videos.id))
        .limit(limit);
      return await buildVideoCards(
        rows.map((r) => r.videos),
        viewerId,
      );
    }

    const conds = [
      eq(videos.visibility, "public"),
      eq(videos.status, "ready"),
      isNull(videos.removedAt),
      isNull(profiles.bannedAt),
    ];
    if (opts.before) {
      const d = new Date(opts.before);
      if (!Number.isNaN(d.getTime())) conds.push(lt(videos.publishedAt, d));
    }
    const rows = await db
      .select()
      .from(videos)
      .innerJoin(profiles, eq(videos.ownerId, profiles.id))
      .where(and(...conds))
      .orderBy(desc(videos.publishedAt), desc(videos.id))
      .limit(limit);
    return await buildVideoCards(
      rows.map((r) => r.videos),
      viewerId,
    );
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryVideoById(viewerId: string | null, videoId: string) {
  try {
    if (!UUID_RE.test(videoId)) return null;
    const [row] = await db
      .select()
      .from(videos)
      .innerJoin(profiles, eq(videos.ownerId, profiles.id))
      .where(eq(videos.id, videoId.toLowerCase()))
      .limit(1);
    if (!row) return null;
    const v = row.videos;
    const owner = row.profiles;
    const isOwner = viewerId !== null && v.ownerId === viewerId;
    const isAdmin = viewerId
      ? Boolean((await db.select().from(admins).where(eq(admins.userId, viewerId)).limit(1))[0])
      : false;
    if (!isOwner && !isAdmin) {
      if (v.visibility !== "public" || v.status !== "ready" || v.removedAt || owner.bannedAt) {
        return null;
      }
    }
    const [card] = await buildVideoCards([v], viewerId);
    return card ?? null;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryProfilePage(viewerId: string | null, rawUsername: string) {
  try {
    const clean = normalizeUsername(rawUsername);
    const [p] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.username, clean))
      .limit(1);
    if (!p) return null;

    const mine = viewerId !== null && p.id === viewerId;
    const [followRow] =
      viewerId && !mine
        ? await db
            .select()
            .from(follows)
            .where(and(eq(follows.followerId, viewerId), eq(follows.followeeId, p.id)))
            .limit(1)
        : [];

    const videoRows = await db
      .select()
      .from(videos)
      .where(
        mine
          ? eq(videos.ownerId, p.id)
          : and(
              eq(videos.ownerId, p.id),
              eq(videos.visibility, "public"),
              eq(videos.status, "ready"),
              isNull(videos.removedAt),
            ),
      )
      .orderBy(desc(videos.createdAt))
      .limit(60);

    const cards = await buildVideoCards(videoRows, viewerId);
    return {
      profile: {
        ...toAuthorRow(p),
        bio: p.bio,
        banned: Boolean(p.bannedAt),
        follower_count: p.followerCount,
        following_count: p.followingCount,
        video_count: p.videoCount,
        like_count: p.likeCount,
      },
      videos: cards,
      following: Boolean(followRow),
      mine,
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryMyClips(viewerId: string | null, kind: "liked" | "saved") {
  try {
    if (!viewerId) return [];
    const table = kind === "liked" ? likes : saves;
    const rows = await db
      .select({ video: videos })
      .from(table)
      .innerJoin(videos, eq(table.videoId, videos.id))
      .innerJoin(profiles, eq(videos.ownerId, profiles.id))
      .where(
        and(
          eq(table.userId, viewerId),
          eq(videos.visibility, "public"),
          eq(videos.status, "ready"),
          isNull(videos.removedAt),
          isNull(profiles.bannedAt),
        ),
      )
      .orderBy(desc(table.createdAt))
      .limit(60);
    return await buildVideoCards(
      rows.map((r) => r.video),
      viewerId,
    );
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryFollowList(
  viewerId: string | null,
  rawUsername: string,
  kind: "followers" | "following",
  limit = 50,
) {
  try {
    if (!(await isFlagEnabled("follow_lists", viewerId))) return null;
    const clean = normalizeUsername(rawUsername);
    const [target] = await db.select().from(profiles).where(eq(profiles.username, clean)).limit(1);
    if (!target || target.bannedAt) return null;

    const maxRows = Math.min(Math.max(1, Number(limit) || 50), 100);
    const rows =
      kind === "followers"
        ? await db
            .select({ profile: profiles })
            .from(follows)
            .innerJoin(profiles, eq(follows.followerId, profiles.id))
            .where(and(eq(follows.followeeId, target.id), isNull(profiles.bannedAt)))
            .orderBy(desc(follows.createdAt))
            .limit(maxRows)
        : await db
            .select({ profile: profiles })
            .from(follows)
            .innerJoin(profiles, eq(follows.followeeId, profiles.id))
            .where(and(eq(follows.followerId, target.id), isNull(profiles.bannedAt)))
            .orderBy(desc(follows.createdAt))
            .limit(maxRows);

    return {
      username: target.username,
      people: rows.map((r) => ({
        ...toAuthorRow(r.profile),
        follower_count: r.profile.followerCount,
        video_count: r.profile.videoCount,
      })),
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryHashtagPage(viewerId: string | null, rawTag: string) {
  try {
    const tag = rawTag.replace(/^#+/, "").toLowerCase();
    if (!/^[a-z0-9_]{1,30}$/.test(tag)) return null;
    const rows = await db
      .select({ video: videos })
      .from(videos)
      .innerJoin(profiles, eq(videos.ownerId, profiles.id))
      .where(
        and(
          eq(videos.visibility, "public"),
          eq(videos.status, "ready"),
          isNull(videos.removedAt),
          isNull(profiles.bannedAt),
          sql`${tag} = ANY(${videos.hashtags})`,
        ),
      )
      .orderBy(desc(videos.publishedAt), desc(videos.id))
      .limit(60);

    const cards = await buildVideoCards(
      rows.map((r) => r.video),
      viewerId,
    );
    const viewCount = rows.reduce((sum, r) => sum + Number(r.video.viewCount || 0), 0);
    return {
      tag,
      clip_count: rows.length,
      view_count: viewCount,
      videos: cards,
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function querySearchAll(viewerId: string | null, rawQ: string) {
  try {
    const q = rawQ.trim().slice(0, 60);
    if (q.length < 2) return { q, people: [], tags: [], clips: [] };
    const pattern = `%${q}%`;

    const [peopleRows, videoRows] = await Promise.all([
      db
        .select()
        .from(profiles)
        .where(
          and(
            isNull(profiles.bannedAt),
            or(ilike(profiles.username, pattern), ilike(profiles.displayName, pattern)),
          ),
        )
        .orderBy(desc(profiles.followerCount))
        .limit(12),
      db
        .select({ video: videos })
        .from(videos)
        .innerJoin(profiles, eq(videos.ownerId, profiles.id))
        .where(
          and(
            eq(videos.visibility, "public"),
            eq(videos.status, "ready"),
            isNull(videos.removedAt),
            isNull(profiles.bannedAt),
            or(ilike(videos.caption, pattern), ilike(profiles.username, pattern)),
          ),
        )
        .orderBy(desc(videos.viewCount), desc(videos.publishedAt))
        .limit(24),
    ]);

    const tagCounts = new Map<string, number>();
    const cleanQ = q.replace(/^#+/, "").toLowerCase();
    for (const r of videoRows) {
      for (const t of r.video.hashtags ?? []) {
        if (t.includes(cleanQ)) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }

    return {
      q,
      people: peopleRows.map((p) => ({
        ...toAuthorRow(p),
        follower_count: p.followerCount,
        video_count: p.videoCount,
      })),
      tags: [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([tag, clips]) => ({ tag, clips })),
      clips: await buildVideoCards(
        videoRows.map((r) => r.video),
        viewerId,
      ),
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryDiscoverPage(viewerId: string | null) {
  try {
    const [creatorRows, clipRows] = await Promise.all([
      db
        .select()
        .from(profiles)
        .where(and(isNull(profiles.bannedAt), eq(profiles.onboarded, true)))
        .orderBy(desc(profiles.followerCount), desc(profiles.videoCount))
        .limit(12),
      db
        .select({ video: videos })
        .from(videos)
        .innerJoin(profiles, eq(videos.ownerId, profiles.id))
        .where(
          and(
            eq(videos.visibility, "public"),
            eq(videos.status, "ready"),
            isNull(videos.removedAt),
            isNull(profiles.bannedAt),
          ),
        )
        .orderBy(desc(videos.viewCount), desc(videos.publishedAt))
        .limit(24),
    ]);

    const tagCounts = new Map<string, number>();
    for (const r of clipRows) {
      for (const t of r.video.hashtags ?? []) {
        tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
      }
    }

    return {
      tags: [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([tag, clips]) => ({ tag, clips })),
      creators: creatorRows.map((p) => ({
        ...toAuthorRow(p),
        follower_count: p.followerCount,
        video_count: p.videoCount,
      })),
      clips: await buildVideoCards(
        clipRows.map((r) => r.video),
        viewerId,
      ),
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryVideoComments(viewerId: string | null, videoId: string, limit = 50) {
  try {
    if (!UUID_RE.test(videoId)) return [];
    const rows = await db
      .select({ comment: comments, author: profiles })
      .from(comments)
      .innerJoin(profiles, eq(comments.authorId, profiles.id))
      .where(
        and(
          eq(comments.videoId, videoId),
          isNull(comments.parentId),
          isNull(comments.removedAt),
          isNull(profiles.bannedAt),
        ),
      )
      .orderBy(desc(comments.createdAt))
      .limit(Math.min(Math.max(1, Number(limit) || 50), 100));

    const commentIds = rows.map((r) => r.comment.id);
    const likedSet = new Set<string>();
    if (viewerId && commentIds.length > 0) {
      const liked = await db
        .select({ commentId: commentLikes.commentId })
        .from(commentLikes)
        .where(and(eq(commentLikes.userId, viewerId), inArray(commentLikes.commentId, commentIds)));
      for (const l of liked) likedSet.add(l.commentId);
    }

    const [videoRow] = await db.select({ ownerId: videos.ownerId }).from(videos).where(eq(videos.id, videoId)).limit(1);

    return rows.map((r) => ({
      id: r.comment.id,
      parent_id: r.comment.parentId,
      body: r.comment.body,
      created_at: iso(r.comment.createdAt),
      like_count: r.comment.likeCount,
      reply_count: r.comment.replyCount,
      liked: likedSet.has(r.comment.id),
      author: toAuthorRow(r.author),
      mine: viewerId !== null && (r.comment.authorId === viewerId || videoRow?.ownerId === viewerId),
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryCommentReplies(viewerId: string | null, commentId: string) {
  try {
    if (!UUID_RE.test(commentId)) return [];
    const rows = await db
      .select({ comment: comments, author: profiles })
      .from(comments)
      .innerJoin(profiles, eq(comments.authorId, profiles.id))
      .where(
        and(
          eq(comments.parentId, commentId),
          isNull(comments.removedAt),
          isNull(profiles.bannedAt),
        ),
      )
      .orderBy(asc(comments.createdAt))
      .limit(50);

    const ids = rows.map((r) => r.comment.id);
    const likedSet = new Set<string>();
    if (viewerId && ids.length > 0) {
      const liked = await db
        .select({ commentId: commentLikes.commentId })
        .from(commentLikes)
        .where(and(eq(commentLikes.userId, viewerId), inArray(commentLikes.commentId, ids)));
      for (const l of liked) likedSet.add(l.commentId);
    }

    return rows.map((r) => ({
      id: r.comment.id,
      parent_id: r.comment.parentId,
      body: r.comment.body,
      created_at: iso(r.comment.createdAt),
      like_count: r.comment.likeCount,
      reply_count: r.comment.replyCount,
      liked: likedSet.has(r.comment.id),
      author: toAuthorRow(r.author),
      mine: viewerId !== null && r.comment.authorId === viewerId,
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function addComment(
  viewerId: string | null,
  videoId: string,
  body: string,
  parentId?: string | null,
) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!(await isFlagEnabled("comments", me.id))) throw new RpcError("comments_off");
    const enabled = await getSettingValue<boolean>("comments_enabled", true);
    if (!enabled) throw new RpcError("comments_off");
    const clean = body.trim();
    if (!clean || clean.length > 500) throw new RpcError("comment_invalid");
    if (!UUID_RE.test(videoId)) throw new RpcError("not_found");

    const [videoRow] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!videoRow || videoRow.removedAt || videoRow.status !== "ready") throw new RpcError("not_found");

    if (parentId) {
      if (!(await isFlagEnabled("comment_threads", me.id))) throw new RpcError("replies_off");
      if (!UUID_RE.test(parentId)) throw new RpcError("not_found");
    }

    const inserted = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(comments)
        .values({
          videoId,
          authorId: me.id,
          parentId: parentId ?? null,
          body: clean,
        })
        .returning();

      await tx
        .update(videos)
        .set({ commentCount: sql`${videos.commentCount} + 1` })
        .where(eq(videos.id, videoId));

      if (parentId) {
        await tx
          .update(comments)
          .set({ replyCount: sql`${comments.replyCount} + 1` })
          .where(eq(comments.id, parentId));

        const [parentRow] = await tx
          .select({ authorId: comments.authorId })
          .from(comments)
          .where(eq(comments.id, parentId))
          .limit(1);
        if (parentRow && parentRow.authorId !== me.id) {
          await tx.insert(notifications).values({
            userId: parentRow.authorId,
            actorId: me.id,
            kind: "reply",
            videoId,
            commentId: created.id,
          });
        }
      } else if (videoRow.ownerId !== me.id) {
        await tx.insert(notifications).values({
          userId: videoRow.ownerId,
          actorId: me.id,
          kind: "comment",
          videoId,
          commentId: created.id,
        });
      }

      return created;
    });

    return {
      id: inserted.id,
      parent_id: inserted.parentId,
      body: inserted.body,
      created_at: iso(inserted.createdAt),
      like_count: inserted.likeCount,
      reply_count: inserted.replyCount,
      liked: false,
      author: toAuthorRow(me),
      mine: true,
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function deleteComment(viewerId: string | null, commentId: string) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!UUID_RE.test(commentId)) throw new RpcError("not_found");
    const [row] = await db.select().from(comments).where(eq(comments.id, commentId)).limit(1);
    if (!row) throw new RpcError("not_found");
    const [videoRow] = await db.select({ ownerId: videos.ownerId }).from(videos).where(eq(videos.id, row.videoId)).limit(1);
    if (row.authorId !== me.id && videoRow?.ownerId !== me.id) throw new RpcError("not_found");

    await db.transaction(async (tx) => {
      const removedDelta = 1 + (row.parentId ? 0 : row.replyCount);
      await tx.delete(comments).where(or(eq(comments.id, commentId), eq(comments.parentId, commentId)));
      await tx
        .update(videos)
        .set({ commentCount: sql`GREATEST(0, ${videos.commentCount} - ${removedDelta})` })
        .where(eq(videos.id, row.videoId));
      if (row.parentId) {
        await tx
          .update(comments)
          .set({ replyCount: sql`GREATEST(0, ${comments.replyCount} - 1)` })
          .where(eq(comments.id, row.parentId));
      }
    });
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function toggleLike(viewerId: string | null, videoId: string, on: boolean) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!(await isFlagEnabled("likes", me.id))) throw new RpcError("likes_off");
    if (!UUID_RE.test(videoId)) throw new RpcError("not_found");
    const [videoRow] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!videoRow || videoRow.removedAt) throw new RpcError("not_found");

    return await db.transaction(async (tx) => {
      if (on) {
        const res = await tx
          .insert(likes)
          .values({ videoId, userId: me.id })
          .onConflictDoNothing()
          .returning();
        if (res.length > 0) {
          await tx
            .update(videos)
            .set({ likeCount: sql`${videos.likeCount} + 1` })
            .where(eq(videos.id, videoId));
          await tx
            .update(profiles)
            .set({ likeCount: sql`${profiles.likeCount} + 1` })
            .where(eq(profiles.id, videoRow.ownerId));
          if (videoRow.ownerId !== me.id) {
            await tx.insert(notifications).values({
              userId: videoRow.ownerId,
              actorId: me.id,
              kind: "like",
              videoId,
            });
          }
        }
      } else {
        const res = await tx
          .delete(likes)
          .where(and(eq(likes.videoId, videoId), eq(likes.userId, me.id)))
          .returning();
        if (res.length > 0) {
          await tx
            .update(videos)
            .set({ likeCount: sql`GREATEST(0, ${videos.likeCount} - 1)` })
            .where(eq(videos.id, videoId));
          await tx
            .update(profiles)
            .set({ likeCount: sql`GREATEST(0, ${profiles.likeCount} - 1)` })
            .where(eq(profiles.id, videoRow.ownerId));
        }
      }
      const [updated] = await tx
        .select({ likeCount: videos.likeCount })
        .from(videos)
        .where(eq(videos.id, videoId))
        .limit(1);
      return { liked: on, like_count: updated?.likeCount ?? 0 };
    });
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function toggleSave(viewerId: string | null, videoId: string, on: boolean) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!(await isFlagEnabled("saves", me.id))) throw new RpcError("saves_off");
    if (!UUID_RE.test(videoId)) throw new RpcError("not_found");
    const [videoRow] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!videoRow || videoRow.removedAt) throw new RpcError("not_found");

    return await db.transaction(async (tx) => {
      if (on) {
        const res = await tx
          .insert(saves)
          .values({ videoId, userId: me.id })
          .onConflictDoNothing()
          .returning();
        if (res.length > 0) {
          await tx
            .update(videos)
            .set({ saveCount: sql`${videos.saveCount} + 1` })
            .where(eq(videos.id, videoId));
        }
      } else {
        const res = await tx
          .delete(saves)
          .where(and(eq(saves.videoId, videoId), eq(saves.userId, me.id)))
          .returning();
        if (res.length > 0) {
          await tx
            .update(videos)
            .set({ saveCount: sql`GREATEST(0, ${videos.saveCount} - 1)` })
            .where(eq(videos.id, videoId));
        }
      }
      const [updated] = await tx
        .select({ saveCount: videos.saveCount })
        .from(videos)
        .where(eq(videos.id, videoId))
        .limit(1);
      return { saved: on, save_count: updated?.saveCount ?? 0 };
    });
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function toggleFollow(viewerId: string | null, targetUserId: string, on: boolean) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!(await isFlagEnabled("follows", me.id))) throw new RpcError("follows_off");
    if (!UUID_RE.test(targetUserId)) throw new RpcError("not_found");
    if (me.id === targetUserId) throw new RpcError("self");
    const [target] = await db.select().from(profiles).where(eq(profiles.id, targetUserId)).limit(1);
    if (!target || target.bannedAt) throw new RpcError("not_found");

    return await db.transaction(async (tx) => {
      if (on) {
        const res = await tx
          .insert(follows)
          .values({ followerId: me.id, followeeId: targetUserId })
          .onConflictDoNothing()
          .returning();
        if (res.length > 0) {
          await tx
            .update(profiles)
            .set({ followingCount: sql`${profiles.followingCount} + 1` })
            .where(eq(profiles.id, me.id));
          await tx
            .update(profiles)
            .set({ followerCount: sql`${profiles.followerCount} + 1` })
            .where(eq(profiles.id, targetUserId));
          await tx.insert(notifications).values({
            userId: targetUserId,
            actorId: me.id,
            kind: "follow",
          });
        }
      } else {
        const res = await tx
          .delete(follows)
          .where(and(eq(follows.followerId, me.id), eq(follows.followeeId, targetUserId)))
          .returning();
        if (res.length > 0) {
          await tx
            .update(profiles)
            .set({ followingCount: sql`GREATEST(0, ${profiles.followingCount} - 1)` })
            .where(eq(profiles.id, me.id));
          await tx
            .update(profiles)
            .set({ followerCount: sql`GREATEST(0, ${profiles.followerCount} - 1)` })
            .where(eq(profiles.id, targetUserId));
        }
      }
      const [updated] = await tx
        .select({ followerCount: profiles.followerCount })
        .from(profiles)
        .where(eq(profiles.id, targetUserId))
        .limit(1);
      return { following: on, follower_count: updated?.followerCount ?? 0 };
    });
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function toggleCommentLike(viewerId: string | null, commentId: string, on: boolean) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!(await isFlagEnabled("comment_threads", me.id))) throw new RpcError("replies_off");
    if (!UUID_RE.test(commentId)) throw new RpcError("not_found");
    const [commentRow] = await db.select().from(comments).where(eq(comments.id, commentId)).limit(1);
    if (!commentRow || commentRow.removedAt) throw new RpcError("not_found");

    return await db.transaction(async (tx) => {
      if (on) {
        const res = await tx
          .insert(commentLikes)
          .values({ commentId, userId: me.id })
          .onConflictDoNothing()
          .returning();
        if (res.length > 0) {
          await tx
            .update(comments)
            .set({ likeCount: sql`${comments.likeCount} + 1` })
            .where(eq(comments.id, commentId));
          if (commentRow.authorId !== me.id) {
            await tx.insert(notifications).values({
              userId: commentRow.authorId,
              actorId: me.id,
              kind: "comment_like",
              videoId: commentRow.videoId,
              commentId,
            });
          }
        }
      } else {
        const res = await tx
          .delete(commentLikes)
          .where(and(eq(commentLikes.commentId, commentId), eq(commentLikes.userId, me.id)))
          .returning();
        if (res.length > 0) {
          await tx
            .update(comments)
            .set({ likeCount: sql`GREATEST(0, ${comments.likeCount} - 1)` })
            .where(eq(comments.id, commentId));
        }
      }
      const [updated] = await tx
        .select({ likeCount: comments.likeCount })
        .from(comments)
        .where(eq(comments.id, commentId))
        .limit(1);
      return { liked: on, like_count: updated?.likeCount ?? 0 };
    });
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function recordView(viewerId: string | null, videoId: string, viewerKey?: string | null) {
  try {
    if (!UUID_RE.test(videoId)) return null;
    const who = viewerId ?? (viewerKey ? viewerKey.slice(0, 80) : null);
    if (!who) return null;
    const todayStr = new Date().toISOString().slice(0, 10);

    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(videoViewLog)
        .values({ videoId, viewer: who })
        .onConflictDoNothing()
        .returning();
      if (inserted.length > 0) {
        await tx
          .update(videos)
          .set({ viewCount: sql`${videos.viewCount} + 1` })
          .where(eq(videos.id, videoId));
        await tx
          .insert(videoViews)
          .values({ videoId, day: todayStr, views: 1 })
          .onConflictDoUpdate({
            target: [videoViews.videoId, videoViews.day],
            set: { views: sql`${videoViews.views} + 1` },
          });
      }
    });
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function recordShare(viewerId: string | null, videoId: string) {
  try {
    if (!viewerId || !UUID_RE.test(videoId)) return null;
    const [updated] = await db
      .update(videos)
      .set({ shareCount: sql`${videos.shareCount} + 1` })
      .where(eq(videos.id, videoId))
      .returning({ shareCount: videos.shareCount });
    return updated?.shareCount ?? null;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function submitReport(
  viewerId: string | null,
  type: "video" | "comment",
  targetId: string,
  reason: string,
  note: string,
) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!(await isFlagEnabled("reports", me.id))) throw new RpcError("reports_off");
    if (!UUID_RE.test(targetId)) throw new RpcError("not_found");

    let videoId = targetId;
    let commentId: string | null = null;
    if (type === "comment") {
      const [c] = await db.select().from(comments).where(eq(comments.id, targetId)).limit(1);
      if (!c) throw new RpcError("not_found");
      videoId = c.videoId;
      commentId = c.id;
    } else {
      const [v] = await db.select().from(videos).where(eq(videos.id, targetId)).limit(1);
      if (!v) throw new RpcError("not_found");
    }

    const [existing] = await db
      .select({ id: reports.id })
      .from(reports)
      .where(
        and(
          eq(reports.reporterId, me.id),
          eq(reports.targetType, type),
          eq(reports.videoId, videoId),
          eq(reports.status, "open"),
        ),
      )
      .limit(1);
    if (existing) return "already";

    await db.insert(reports).values({
      reporterId: me.id,
      targetType: type,
      videoId,
      commentId,
      reason: reason.slice(0, 60),
      note: note.trim().slice(0, 300),
    });
    return "ok";
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryInboxPage(viewerId: string | null) {
  try {
    if (!viewerId) return [];
    const rows = await db
      .select({
        notice: notifications,
        actor: profiles,
        video: videos,
        comment: comments,
      })
      .from(notifications)
      .innerJoin(profiles, eq(notifications.actorId, profiles.id))
      .leftJoin(videos, eq(notifications.videoId, videos.id))
      .leftJoin(comments, eq(notifications.commentId, comments.id))
      .where(eq(notifications.userId, viewerId))
      .orderBy(desc(notifications.createdAt))
      .limit(60);

    return rows.map((r) => ({
      id: r.notice.id,
      kind: r.notice.kind,
      created_at: iso(r.notice.createdAt),
      unread: !r.notice.readAt,
      actor: toAuthorRow(r.actor),
      video: r.video ? { id: r.video.id, caption: r.video.caption, thumbnail_url: r.video.thumbnailUrl } : null,
      comment: r.comment?.body ?? null,
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryInboxUnread(viewerId: string | null) {
  try {
    if (!viewerId) return 0;
    const rows = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, viewerId), isNull(notifications.readAt)));
    return rows.length;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function markInboxRead(viewerId: string | null) {
  try {
    if (!viewerId) return true;
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, viewerId), isNull(notifications.readAt)));
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryDmUnread(viewerId: string | null) {
  try {
    if (!viewerId) return 0;
    const rows = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.receiverId, viewerId), isNull(messages.readAt)));
    return rows.length;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryDmThreads(viewerId: string | null, limit = 40) {
  try {
    if (!viewerId) return [];
    const rows = await db
      .select({ msg: messages, video: videos })
      .from(messages)
      .leftJoin(videos, eq(messages.videoId, videos.id))
      .where(or(eq(messages.senderId, viewerId), eq(messages.receiverId, viewerId)))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(200);

    const partnerIds: string[] = [];
    const byPartner = new Map<string, { last: typeof rows[number]; unread: number }>();

    for (const r of rows) {
      const partnerId = r.msg.senderId === viewerId ? r.msg.receiverId : r.msg.senderId;
      const existing = byPartner.get(partnerId);
      const isUnread = r.msg.receiverId === viewerId && !r.msg.readAt;
      if (!existing) {
        partnerIds.push(partnerId);
        byPartner.set(partnerId, { last: r, unread: isUnread ? 1 : 0 });
      } else if (isUnread) {
        existing.unread += 1;
      }
    }

    const limitedIds = partnerIds.slice(0, limit);
    if (limitedIds.length === 0) return [];
    const partnerProfiles = await db
      .select()
      .from(profiles)
      .where(and(inArray(profiles.id, limitedIds), isNull(profiles.bannedAt)));
    const profileMap = new Map(partnerProfiles.map((p) => [p.id, p]));

    const videoOwnerIds = [...new Set(rows.map((r) => r.video?.ownerId).filter((x): x is string => Boolean(x)))];
    const videoOwners = videoOwnerIds.length
      ? await db.select().from(profiles).where(inArray(profiles.id, videoOwnerIds))
      : [];
    const ownerNameMap = new Map(videoOwners.map((p) => [p.id, p.username]));

    return limitedIds.flatMap((pid) => {
      const person = profileMap.get(pid);
      const info = byPartner.get(pid);
      if (!person || !info) return [];
      const m = info.last.msg;
      const v = info.last.video;
      return [
        {
          with: { ...toAuthorRow(person), follower_count: person.followerCount, video_count: person.videoCount },
          last: {
            id: m.id,
            body: m.body,
            created_at: iso(m.createdAt),
            mine: m.senderId === viewerId,
            video: v
              ? {
                  id: v.id,
                  caption: v.caption,
                  thumbnail_url: v.thumbnailUrl,
                  username: ownerNameMap.get(v.ownerId) ?? "",
                }
              : null,
            had_video: m.hadVideo,
          },
          unread: info.unread,
        },
      ];
    });
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryDmThread(viewerId: string | null, rawUsername: string) {
  try {
    if (!viewerId) return null;
    const clean = normalizeUsername(rawUsername);
    const [person] = await db
      .select()
      .from(profiles)
      .where(and(eq(profiles.username, clean), isNull(profiles.bannedAt)))
      .limit(1);
    if (!person || person.id === viewerId) return null;

    await db
      .update(messages)
      .set({ readAt: new Date() })
      .where(and(eq(messages.senderId, person.id), eq(messages.receiverId, viewerId), isNull(messages.readAt)));

    const rows = await db
      .select({ msg: messages, video: videos })
      .from(messages)
      .leftJoin(videos, eq(messages.videoId, videos.id))
      .where(
        or(
          and(eq(messages.senderId, viewerId), eq(messages.receiverId, person.id)),
          and(eq(messages.senderId, person.id), eq(messages.receiverId, viewerId)),
        ),
      )
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(100);

    const videoOwnerIds = [...new Set(rows.map((r) => r.video?.ownerId).filter((x): x is string => Boolean(x)))];
    const videoOwners = videoOwnerIds.length
      ? await db.select().from(profiles).where(inArray(profiles.id, videoOwnerIds))
      : [];
    const ownerNameMap = new Map(videoOwners.map((p) => [p.id, p.username]));

    return {
      with: { ...toAuthorRow(person), follower_count: person.followerCount, video_count: person.videoCount },
      messages: rows.map((r) => ({
        id: r.msg.id,
        body: r.msg.body,
        created_at: iso(r.msg.createdAt),
        mine: r.msg.senderId === viewerId,
        video: r.video
          ? {
              id: r.video.id,
              caption: r.video.caption,
              thumbnail_url: r.video.thumbnailUrl,
              username: ownerNameMap.get(r.video.ownerId) ?? "",
            }
          : null,
        had_video: r.msg.hadVideo,
      })),
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function sendMessage(
  viewerId: string | null,
  toId: string,
  body: string,
  videoId?: string | null,
) {
  try {
    const me = await requireActiveProfile(viewerId);
    if (!(await isFlagEnabled("messages", me.id))) throw new RpcError("messages_off");
    if (!UUID_RE.test(toId)) throw new RpcError("not_found");
    if (toId === me.id) throw new RpcError("self");
    const clean = body.trim();
    if ((!clean && !videoId) || clean.length > 1000) throw new RpcError("message_invalid");

    const [recipient] = await db.select().from(profiles).where(eq(profiles.id, toId)).limit(1);
    if (!recipient || recipient.bannedAt) throw new RpcError("not_found");

    let validVideo: typeof videos.$inferSelect | null = null;
    if (videoId) {
      if (!UUID_RE.test(videoId)) throw new RpcError("not_found");
      const [v] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
      if (!v || v.removedAt) throw new RpcError("not_found");
      validVideo = v;
    }

    const [created] = await db
      .insert(messages)
      .values({
        senderId: me.id,
        receiverId: toId,
        body: clean,
        videoId: validVideo?.id ?? null,
        hadVideo: Boolean(validVideo),
      })
      .returning();

    let ownerUsername = "";
    if (validVideo) {
      const [vo] = await db.select({ username: profiles.username }).from(profiles).where(eq(profiles.id, validVideo.ownerId)).limit(1);
      ownerUsername = vo?.username ?? "";
    }

    return {
      id: created.id,
      body: created.body,
      created_at: iso(created.createdAt),
      mine: true,
      video: validVideo
        ? {
            id: validVideo.id,
            caption: validVideo.caption,
            thumbnail_url: validVideo.thumbnailUrl,
            username: ownerUsername,
          }
        : null,
      had_video: created.hadVideo,
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function usernameAvailable(rawName: string, currentUserId?: string | null) {
  try {
    const clean = normalizeUsername(rawName);
    if (usernameProblem(clean)) return false;
    const rows = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(
        currentUserId
          ? and(eq(profiles.username, clean), ne(profiles.id, currentUserId))
          : eq(profiles.username, clean),
      )
      .limit(1);
    return rows.length === 0;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function completeSignup(userId: string | null, rawUsername: string, birthdate: string) {
  try {
    const me = await requireActiveProfile(userId);
    const clean = normalizeUsername(rawUsername);
    if (usernameProblem(clean)) throw new RpcError("invalid_username");
    const bdProblem = birthdateProblem(birthdate);
    if (bdProblem) throw new RpcError(bdProblem);

    const existing = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.username, clean), ne(profiles.id, me.id)))
      .limit(1);
    if (existing.length > 0) throw new RpcError("username_taken");

    await db
      .update(profiles)
      .set({
        username: clean,
        birthdate,
        onboarded: true,
      })
      .where(eq(profiles.id, me.id));

    return { ok: true };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function updateProfile(
  userId: string | null,
  input: { displayName: string; username: string; bio: string },
) {
  try {
    const me = await requireActiveProfile(userId);
    const clean = normalizeUsername(input.username);
    if (usernameProblem(clean)) throw new RpcError("invalid_username");

    const existing = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.username, clean), ne(profiles.id, me.id)))
      .limit(1);
    if (existing.length > 0) throw new RpcError("username_taken");

    await db
      .update(profiles)
      .set({
        displayName: input.displayName.trim().slice(0, 50),
        username: clean,
        bio: input.bio.trim().slice(0, 300),
      })
      .where(eq(profiles.id, me.id));

    return { ok: true };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function deleteAccount(userId: string | null) {
  try {
    if (!userId) throw new RpcError("not_signed_in");
    await db.delete(users).where(eq(users.id, userId));
    return { ok: true };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function deleteVideo(userId: string | null, videoId: string) {
  try {
    const me = await requireActiveProfile(userId);
    if (!UUID_RE.test(videoId)) throw new RpcError("not_found");
    const [v] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!v || v.ownerId !== me.id) throw new RpcError("not_found");
    await db.transaction(async (tx) => {
      await tx.delete(videos).where(eq(videos.id, videoId));
      if (v.status === "ready" && !v.removedAt) {
        await tx
          .update(profiles)
          .set({ videoCount: sql`GREATEST(0, ${profiles.videoCount} - 1)` })
          .where(eq(profiles.id, me.id));
      }
    });
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function createUploadRecord(
  userId: string,
  clip: {
    caption: string;
    hashtags: string[];
    bytes: number;
    mime: string;
    durationS: number | null;
    coverAt: number | null;
    visibility: "public" | "private";
  },
) {
  try {
    const me = await requireActiveProfile(userId);
    if (!(await isFlagEnabled("upload", me.id))) return { error: "upload_off" };
    const who = await getSettingValue<string>("upload_who", "everyone");
    if (who === "verified" && !me.verified) return { error: "upload_restricted" };
    if (who === "invite" && !me.invited) return { error: "upload_restricted" };

    const ext = VIDEO_TYPES[clip.mime];
    if (!ext) return { error: "bad_type" };

    const [created] = await db
      .insert(videos)
      .values({
        ownerId: me.id,
        caption: clip.caption.trim().slice(0, 300),
        hashtags: cleanHashtags(clip.hashtags),
        visibility: clip.visibility,
        status: "uploading",
        sourceBytes: clip.bytes,
        sourceMime: clip.mime,
        durationS: clip.durationS,
        coverAt: clip.coverAt,
      })
      .returning({ id: videos.id });

    const sourceKey = `uploads/${me.id}/${created.id}/source.${ext}`;
    await db.update(videos).set({ sourceKey }).where(eq(videos.id, created.id));
    return { videoId: created.id, key: sourceKey };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function getVideoForUpload(id: string) {
  try {
    if (!UUID_RE.test(id)) return null;
    const [row] = await db
      .select({
        id: videos.id,
        ownerId: videos.ownerId,
        status: videos.status,
        sourceKey: videos.sourceKey,
        sourceBytes: videos.sourceBytes,
        sourceMime: videos.sourceMime,
      })
      .from(videos)
      .where(eq(videos.id, id))
      .limit(1);
    return row ?? null;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function finishUploadRecord(id: string) {
  try {
    if (!UUID_RE.test(id)) return "not_found";
    const [row] = await db
      .select({
        id: videos.id,
        ownerId: videos.ownerId,
        status: videos.status,
        sourceKey: videos.sourceKey,
      })
      .from(videos)
      .where(eq(videos.id, id))
      .limit(1);
    if (!row) return "not_found";

    await db.transaction(async (tx) => {
      if (row.sourceKey) {
        const wasReady = row.status === "ready";
        await tx
          .update(videos)
          .set({
            status: "ready",
            hlsKey: row.sourceKey,
            ...(wasReady ? {} : { publishedAt: new Date() }),
          })
          .where(eq(videos.id, id));
        if (!wasReady) {
          await tx
            .update(profiles)
            .set({ videoCount: sql`${profiles.videoCount} + 1` })
            .where(eq(profiles.id, row.ownerId));
        }
        await tx
          .insert(encodeJobs)
          .values({ videoId: id, status: "done", progress: 100 })
          .onConflictDoUpdate({
            target: encodeJobs.videoId,
            set: { status: "done", progress: 100, updatedAt: new Date() },
          });
      } else {
        await tx.update(videos).set({ status: "uploaded" }).where(eq(videos.id, id));
        await tx
          .insert(encodeJobs)
          .values({ videoId: id, status: "queued", progress: 0 })
          .onConflictDoNothing();
      }
    });
    return null;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function abandonUploadRecord(id: string, reason: string) {
  try {
    if (!UUID_RE.test(id)) return "not_found";
    await db.update(videos).set({ status: "failed", error: reason.slice(0, 200) }).where(eq(videos.id, id));
    return null;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function getVideoStatusRecord(id: string) {
  try {
    if (!UUID_RE.test(id)) return null;
    const [row] = await db
      .select({
        id: videos.id,
        owner_id: videos.ownerId,
        status: videos.status,
        thumbnail_url: videos.thumbnailUrl,
        error: videos.error,
      })
      .from(videos)
      .where(eq(videos.id, id))
      .limit(1);
    return row ?? null;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function getEncodeJobRecord(videoId: string) {
  try {
    if (!UUID_RE.test(videoId)) return null;
    const [row] = await db
      .select({
        status: encodeJobs.status,
        progress: encodeJobs.progress,
        attempts: encodeJobs.attempts,
      })
      .from(encodeJobs)
      .where(eq(encodeJobs.videoId, videoId))
      .limit(1);
    return row ?? null;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function queryCreatorStudioAnalytics(userId: string, rawDays = 30) {
  try {
    const windowDays = ([7, 14, 30, 90] as const).includes(rawDays as 7 | 14 | 30 | 90)
      ? (rawDays as 7 | 14 | 30 | 90)
      : 30;

    const [profileRow] = await db.select().from(profiles).where(eq(profiles.id, userId)).limit(1);
    if (!profileRow) return null;

    const videoRows = await db
      .select()
      .from(videos)
      .where(and(eq(videos.ownerId, userId), isNull(videos.removedAt)))
      .orderBy(desc(videos.viewCount), desc(videos.createdAt));

    const now = new Date();
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const dayMs = 86_400_000;
    const sinceDate = new Date(todayMs - (windowDays * 2 - 1) * dayMs);
    const sinceDayStr = sinceDate.toISOString().slice(0, 10);

    const currentDays: string[] = [];
    for (let i = windowDays - 1; i >= 0; i -= 1) {
      currentDays.push(new Date(todayMs - i * dayMs).toISOString().slice(0, 10));
    }
    const currentDaySet = new Set(currentDays);

    const prevDays = new Set<string>();
    for (let i = windowDays * 2 - 1; i >= windowDays; i -= 1) {
      prevDays.add(new Date(todayMs - i * dayMs).toISOString().slice(0, 10));
    }

    const videoIds = videoRows.map((v) => v.id);

    const [viewRows, likeRows, commentRows, saveRows, followRows] = await Promise.all([
      videoIds.length > 0
        ? db
            .select({
              videoId: videoViews.videoId,
              day: videoViews.day,
              views: videoViews.views,
            })
            .from(videoViews)
            .where(and(inArray(videoViews.videoId, videoIds), sql`${videoViews.day} >= ${sinceDayStr}::date`))
        : Promise.resolve([]),
      videoIds.length > 0
        ? db
            .select({
              day: sql<string>`to_char(${likes.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
              count: sql<number>`count(*)::int`,
            })
            .from(likes)
            .where(and(inArray(likes.videoId, videoIds), sql`${likes.createdAt} >= ${sinceDate}`))
            .groupBy(sql`to_char(${likes.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`)
        : Promise.resolve([]),
      videoIds.length > 0
        ? db
            .select({
              day: sql<string>`to_char(${comments.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
              count: sql<number>`count(*)::int`,
            })
            .from(comments)
            .where(and(inArray(comments.videoId, videoIds), isNull(comments.removedAt), sql`${comments.createdAt} >= ${sinceDate}`))
            .groupBy(sql`to_char(${comments.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`)
        : Promise.resolve([]),
      videoIds.length > 0
        ? db
            .select({
              day: sql<string>`to_char(${saves.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
              count: sql<number>`count(*)::int`,
            })
            .from(saves)
            .where(and(inArray(saves.videoId, videoIds), sql`${saves.createdAt} >= ${sinceDate}`))
            .groupBy(sql`to_char(${saves.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`)
        : Promise.resolve([]),
      db
        .select({
          day: sql<string>`to_char(${follows.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`,
          count: sql<number>`count(*)::int`,
        })
        .from(follows)
        .where(and(eq(follows.followeeId, userId), sql`${follows.createdAt} >= ${sinceDate}`))
        .groupBy(sql`to_char(${follows.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD')`),
    ]);

    const dayViewsMap = new Map<string, number>();
    const perVideoDayViews = new Map<string, Map<string, number>>();
    let periodViews = 0;
    let prevPeriodViews = 0;

    for (const r of viewRows) {
      const dayKey = String(r.day).slice(0, 10);
      const count = Math.max(0, Number(r.views) || 0);
      if (currentDaySet.has(dayKey)) {
        periodViews += count;
        dayViewsMap.set(dayKey, (dayViewsMap.get(dayKey) ?? 0) + count);
        let vm = perVideoDayViews.get(r.videoId);
        if (!vm) {
          vm = new Map();
          perVideoDayViews.set(r.videoId, vm);
        }
        vm.set(dayKey, (vm.get(dayKey) ?? 0) + count);
      } else if (prevDays.has(dayKey)) {
        prevPeriodViews += count;
      }
    }

    const toCountSeries = (rows: { day: string; count: number }[]) => {
      const map = new Map<string, number>();
      let currentSum = 0;
      let prevSum = 0;
      for (const r of rows) {
        const dayKey = String(r.day).slice(0, 10);
        const count = Math.max(0, Number(r.count) || 0);
        if (currentDaySet.has(dayKey)) {
          currentSum += count;
          map.set(dayKey, (map.get(dayKey) ?? 0) + count);
        } else if (prevDays.has(dayKey)) {
          prevSum += count;
        }
      }
      return { map, currentSum, prevSum };
    };

    const likeSeries = toCountSeries(likeRows);
    const commentSeries = toCountSeries(commentRows);
    const saveSeries = toCountSeries(saveRows);
    const followSeries = toCountSeries(followRows);

    const daily = currentDays.map((day) => ({
      day,
      views: dayViewsMap.get(day) ?? 0,
      likes: likeSeries.map.get(day) ?? 0,
      comments: commentSeries.map.get(day) ?? 0,
      saves: saveSeries.map.get(day) ?? 0,
      follows: followSeries.map.get(day) ?? 0,
    }));

    let totalViews = 0;
    let totalLikes = 0;
    let totalComments = 0;
    let totalShares = 0;
    let totalSaves = 0;
    let publishedClips = 0;
    let privateClips = 0;
    let processingClips = 0;

    const tagMap = new Map<string, { videos: number; views: number; likes: number; interactions: number }>();

    const videoMetrics = videoRows.map((v) => {
      const views = Math.max(0, Number(v.viewCount) || 0);
      const vLikes = Math.max(0, Number(v.likeCount) || 0);
      const vComments = Math.max(0, Number(v.commentCount) || 0);
      const vShares = Math.max(0, Number(v.shareCount) || 0);
      const vSaves = Math.max(0, Number(v.saveCount) || 0);
      const interactions = vLikes + vComments + vShares + vSaves;
      const engagementRate = views > 0 ? interactions / views : 0;

      totalViews += views;
      totalLikes += vLikes;
      totalComments += vComments;
      totalShares += vShares;
      totalSaves += vSaves;

      if (v.status === "ready") {
        publishedClips += 1;
        if (v.visibility === "private") privateClips += 1;
      } else if (v.status === "uploading" || v.status === "uploaded" || v.status === "encoding") {
        processingClips += 1;
      }

      for (const rawTag of v.hashtags ?? []) {
        const tag = rawTag.trim().toLowerCase();
        if (!tag) continue;
        const prev = tagMap.get(tag) ?? { videos: 0, views: 0, likes: 0, interactions: 0 };
        prev.videos += 1;
        prev.views += views;
        prev.likes += vLikes;
        prev.interactions += interactions;
        tagMap.set(tag, prev);
      }

      const vm = perVideoDayViews.get(v.id);
      let videoPeriodViews = 0;
      const dailyViews = currentDays.map((day) => {
        const count = vm?.get(day) ?? 0;
        videoPeriodViews += count;
        return { day, views: count };
      });

      return {
        id: v.id,
        caption: v.caption,
        hashtags: v.hashtags ?? [],
        visibility: v.visibility === "private" ? ("private" as const) : ("public" as const),
        status: v.status,
        durationS: v.durationS,
        hlsKey: v.hlsKey,
        thumbnailUrl: v.thumbnailUrl,
        sourceBytes: v.sourceBytes,
        viewCount: views,
        periodViews: videoPeriodViews,
        likeCount: vLikes,
        commentCount: vComments,
        shareCount: vShares,
        saveCount: vSaves,
        engagementRate,
        createdAt: iso(v.createdAt) ?? now.toISOString(),
        publishedAt: iso(v.publishedAt),
        dailyViews,
      };
    });

    const hashtags = [...tagMap.entries()]
      .map(([tag, stat]) => ({
        tag,
        videos: stat.videos,
        views: stat.views,
        likes: stat.likes,
        engagementRate: stat.views > 0 ? stat.interactions / stat.views : 0,
      }))
      .sort((a, b) => b.views - a.views || b.likes - a.likes)
      .slice(0, 12);

    const totalInteractions = totalLikes + totalComments + totalShares + totalSaves;

    return {
      days: windowDays,
      profile: {
        id: profileRow.id,
        username: profileRow.username,
        displayName: profileRow.displayName || profileRow.username,
        avatarUrl: profileRow.avatarUrl,
        verified: profileRow.verified,
        followerCount: profileRow.followerCount,
        followingCount: profileRow.followingCount,
        videoCount: profileRow.videoCount,
        likeCount: profileRow.likeCount,
      },
      totals: {
        views: totalViews,
        likes: totalLikes,
        comments: totalComments,
        shares: totalShares,
        saves: totalSaves,
        interactions: totalInteractions,
        engagementRate: totalViews > 0 ? totalInteractions / totalViews : 0,
        avgViewsPerClip: publishedClips > 0 ? Math.round(totalViews / publishedClips) : 0,
        publishedClips,
        privateClips,
        processingClips,
      },
      period: {
        views: periodViews,
        prevViews: prevPeriodViews,
        likes: likeSeries.currentSum,
        prevLikes: likeSeries.prevSum,
        comments: commentSeries.currentSum,
        prevComments: commentSeries.prevSum,
        saves: saveSeries.currentSum,
        prevSaves: saveSeries.prevSum,
        follows: followSeries.currentSum,
        prevFollows: followSeries.prevSum,
      },
      daily,
      videos: videoMetrics,
      hashtags,
    };
  } catch (error) {
    return wrapDbError(error);
  }
}
