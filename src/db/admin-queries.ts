import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, or } from "drizzle-orm";
import { db } from "./index.ts";
import { RpcError, wrapDbError } from "./errors.ts";
import {
  adminLog,
  admins,
  comments,
  encodeJobs,
  featureFlags,
  profiles,
  reports,
  siteSettings,
  videoViews,
  videos,
} from "./schema.ts";
import { isFlagMode } from "@/lib/flags-core";
import { invalidateFlagsCache } from "@/lib/flags";
import { invalidateVideoMediaCache } from "./queries.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function iso(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  return d instanceof Date ? d.toISOString() : String(d);
}

async function requireAdmin(userId: string | null): Promise<string> {
  if (!userId) throw new RpcError("not_signed_in");
  const [row] = await db.select({ userId: admins.userId }).from(admins).where(eq(admins.userId, userId)).limit(1);
  if (!row) throw new RpcError("not_admin");
  return userId;
}

async function whoMap(ids: (string | null | undefined)[]): Promise<Map<string, { id: string; username: string }>> {
  const valid = [...new Set(ids.filter((x): x is string => Boolean(x)))];
  if (valid.length === 0) return new Map();
  const rows = await db
    .select({ id: profiles.id, username: profiles.username })
    .from(profiles)
    .where(inArray(profiles.id, valid));
  return new Map(rows.map((r) => [r.id, { id: r.id, username: r.username }]));
}

export async function adminReadFlags(userId: string) {
  try {
    await requireAdmin(userId);
    const rows = await db.select().from(featureFlags).orderBy(asc(featureFlags.key));
    const whos = await whoMap(rows.map((r) => r.updatedBy));
    return rows.map((r) => ({
      key: r.key,
      label: r.label,
      description: r.description,
      mode: r.mode,
      testers: (r.users ?? []).length,
      me_listed: (r.users ?? []).includes(userId),
      updated_at: iso(r.updatedAt),
      updated_by: r.updatedBy ? whos.get(r.updatedBy) ?? null : null,
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminReadSettings(userId: string) {
  try {
    await requireAdmin(userId);
    const rows = await db.select().from(siteSettings).orderBy(asc(siteSettings.sort));
    const whos = await whoMap(rows.map((r) => r.updatedBy));
    return rows.map((r) => ({
      key: r.key,
      label: r.label,
      description: r.description,
      kind: r.kind,
      value: r.value,
      options: r.options ?? [],
      min: r.minValue,
      max: r.maxValue,
      updated_at: iso(r.updatedAt),
      updated_by: r.updatedBy ? whos.get(r.updatedBy) ?? null : null,
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminReadVideos(userId: string, opts: { q?: string; state?: string }) {
  try {
    await requireAdmin(userId);
    const q = (opts.q ?? "").trim().slice(0, 100);
    const state = opts.state ?? "all";

    const conds = [];
    if (state === "live") {
      conds.push(eq(videos.status, "ready"), isNull(videos.removedAt));
    } else if (state === "removed") {
      conds.push(isNotNull(videos.removedAt));
    } else if (state === "processing") {
      conds.push(inArray(videos.status, ["uploading", "uploaded", "processing"]));
    } else if (state === "failed") {
      conds.push(eq(videos.status, "failed"));
    }

    if (q) {
      const pattern = `%${q}%`;
      if (UUID_RE.test(q)) {
        conds.push(eq(videos.id, q.toLowerCase()));
      } else {
        conds.push(or(ilike(videos.caption, pattern), ilike(profiles.username, pattern)));
      }
    }

    const rows = await db
      .select({ video: videos, owner: profiles })
      .from(videos)
      .innerJoin(profiles, eq(videos.ownerId, profiles.id))
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(videos.createdAt))
      .limit(100);

    const openReportRows = await db
      .select({ videoId: reports.videoId })
      .from(reports)
      .where(eq(reports.status, "open"));
    const reportCounts = new Map<string, number>();
    for (const r of openReportRows) {
      reportCounts.set(r.videoId, (reportCounts.get(r.videoId) ?? 0) + 1);
    }

    return rows.map((r) => ({
      id: r.video.id,
      caption: r.video.caption,
      hashtags: r.video.hashtags ?? [],
      status: r.video.status,
      visibility: r.video.visibility,
      thumbnail_url: r.video.thumbnailUrl,
      duration_s: r.video.durationS,
      error: r.video.error,
      view_count: r.video.viewCount,
      like_count: r.video.likeCount,
      comment_count: r.video.commentCount,
      created_at: iso(r.video.createdAt),
      removed: Boolean(r.video.removedAt),
      removed_reason: r.video.removedReason,
      owner: { id: r.owner.id, username: r.owner.username },
      open_reports: reportCounts.get(r.video.id) ?? 0,
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminReadAccounts(userId: string, opts: { q?: string; state?: string }) {
  try {
    await requireAdmin(userId);
    const q = (opts.q ?? "").trim().slice(0, 100);
    const state = opts.state ?? "all";
    const conds = [];
    if (state === "banned") conds.push(isNotNull(profiles.bannedAt));
    if (state === "verified") conds.push(eq(profiles.verified, true));
    if (state === "invited") conds.push(eq(profiles.invited, true));
    if (q) {
      const pattern = `%${q}%`;
      conds.push(or(ilike(profiles.username, pattern), ilike(profiles.displayName, pattern)));
    }

    const rows = await db
      .select()
      .from(profiles)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(profiles.createdAt))
      .limit(100);
    const adminRows = await db.select({ userId: admins.userId }).from(admins);
    const adminSet = new Set(adminRows.map((a) => a.userId));

    return rows.map((p) => ({
      id: p.id,
      username: p.username,
      display_name: p.displayName || p.username,
      avatar_url: p.avatarUrl,
      verified: p.verified,
      invited: p.invited,
      onboarded: p.onboarded,
      banned: Boolean(p.bannedAt),
      banned_reason: p.bannedReason,
      is_admin: adminSet.has(p.id),
      video_count: p.videoCount,
      follower_count: p.followerCount,
      created_at: iso(p.createdAt),
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminReadReports(userId: string, status: "open" | "closed") {
  try {
    await requireAdmin(userId);
    const rows = await db
      .select({ report: reports, video: videos, comment: comments })
      .from(reports)
      .innerJoin(videos, eq(reports.videoId, videos.id))
      .leftJoin(comments, eq(reports.commentId, comments.id))
      .where(status === "open" ? eq(reports.status, "open") : inArray(reports.status, ["actioned", "dismissed"]))
      .orderBy(desc(reports.createdAt))
      .limit(100);

    const whos = await whoMap([
      ...rows.map((r) => r.report.reporterId),
      ...rows.map((r) => r.report.resolvedBy),
      ...rows.map((r) => r.video.ownerId),
      ...rows.map((r) => r.comment?.authorId),
    ]);

    return rows.map((r) => ({
      id: r.report.id,
      target_type: r.report.targetType,
      reason: r.report.reason,
      note: r.report.note,
      status: r.report.status,
      created_at: iso(r.report.createdAt),
      resolved_at: iso(r.report.resolvedAt),
      reporter: whos.get(r.report.reporterId) ?? null,
      resolved_by: r.report.resolvedBy ? whos.get(r.report.resolvedBy) ?? null : null,
      video: {
        id: r.video.id,
        caption: r.video.caption,
        thumbnail_url: r.video.thumbnailUrl,
        removed: Boolean(r.video.removedAt),
        owner: whos.get(r.video.ownerId) ?? null,
      },
      comment: r.comment
        ? {
            id: r.comment.id,
            body: r.comment.body,
            removed: Boolean(r.comment.removedAt),
            author: whos.get(r.comment.authorId) ?? null,
          }
        : null,
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminReadLog(userId: string, limit = 100) {
  try {
    await requireAdmin(userId);
    const rows = await db
      .select()
      .from(adminLog)
      .orderBy(desc(adminLog.createdAt), desc(adminLog.id))
      .limit(Math.min(Math.max(1, Number(limit) || 100), 200));
    const whos = await whoMap(rows.map((r) => r.actorId));
    return rows.map((r) => ({
      id: r.id,
      action: r.action,
      target_type: r.targetType,
      target_id: r.targetId,
      target_name: null,
      details: r.details ?? {},
      created_at: iso(r.createdAt),
      actor: r.actorId ? whos.get(r.actorId) ?? null : null,
    }));
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminReadStats(userId: string, days = 14) {
  try {
    await requireAdmin(userId);
    const numDays = [7, 14, 30].includes(days) ? days : 14;
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - (numDays - 1));
    since.setUTCHours(0, 0, 0, 0);

    const [allProfiles, allVideos, openReportRows, jobRows, viewRows] = await Promise.all([
      db.select({ createdAt: profiles.createdAt, bannedAt: profiles.bannedAt }).from(profiles),
      db.select({ createdAt: videos.createdAt, viewCount: videos.viewCount, status: videos.status }).from(videos),
      db.select({ id: reports.id }).from(reports).where(eq(reports.status, "open")),
      db.select({ status: encodeJobs.status }).from(encodeJobs).where(inArray(encodeJobs.status, ["queued", "processing"])),
      db.select().from(videoViews).where(gte(videoViews.day, since.toISOString().slice(0, 10))),
    ]);

    const dayList: { day: string; signups: number; uploads: number; views: number }[] = [];
    const byDay = new Map<string, { day: string; signups: number; uploads: number; views: number }>();
    for (let i = 0; i < numDays; i++) {
      const d = new Date(since);
      d.setUTCDate(since.getUTCDate() + i);
      const key = d.toISOString().slice(0, 10);
      const entry = { day: key, signups: 0, uploads: 0, views: 0 };
      dayList.push(entry);
      byDay.set(key, entry);
    }

    for (const p of allProfiles) {
      const k = p.createdAt.toISOString().slice(0, 10);
      const e = byDay.get(k);
      if (e) e.signups += 1;
    }
    for (const v of allVideos) {
      const k = v.createdAt.toISOString().slice(0, 10);
      const e = byDay.get(k);
      if (e) e.uploads += 1;
    }
    for (const vw of viewRows) {
      const e = byDay.get(String(vw.day));
      if (e) e.views += vw.views;
    }

    return {
      days: dayList,
      totals: {
        accounts: allProfiles.length,
        clips: allVideos.length,
        views: allVideos.reduce((s, v) => s + Number(v.viewCount || 0), 0),
        open_reports: openReportRows.length,
        banned: allProfiles.filter((p) => Boolean(p.bannedAt)).length,
        in_queue: jobRows.length,
        failed: allVideos.filter((v) => v.status === "failed").length,
      },
    };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminSetFeatureFlag(userId: string | null, key: string, mode: string) {
  try {
    const me = await requireAdmin(userId);
    if (!isFlagMode(mode)) throw new RpcError("bad_mode");
    const [flag] = await db.select().from(featureFlags).where(eq(featureFlags.key, key)).limit(1);
    if (!flag) throw new RpcError("not_found");
    if (key === "admin" && mode === "off") throw new RpcError("locked");

    const users = [...(flag.users ?? [])];
    if (mode === "test" && !users.includes(me)) users.push(me);

    await db.transaction(async (tx) => {
      await tx
        .update(featureFlags)
        .set({ mode, users, updatedBy: me, updatedAt: new Date() })
        .where(eq(featureFlags.key, key));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "flag.set",
        targetType: "flag",
        targetId: key,
        details: { from: flag.mode, to: mode },
      });
    });
    invalidateFlagsCache();
    return { key, mode };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminSetSiteSetting(userId: string | null, key: string, value: unknown) {
  try {
    const me = await requireAdmin(userId);
    const [s] = await db.select().from(siteSettings).where(eq(siteSettings.key, key)).limit(1);
    if (!s) throw new RpcError("not_found");
    if (value === null || value === undefined) throw new RpcError("bad_value");

    if (s.kind === "number") {
      if (typeof value !== "number" || !Number.isInteger(value)) throw new RpcError("bad_value");
      if (s.minValue !== null && value < s.minValue) throw new RpcError("bad_value");
      if (s.maxValue !== null && value > s.maxValue) throw new RpcError("bad_value");
    } else if (s.kind === "choice") {
      if (typeof value !== "string" || !(s.options ?? []).includes(value)) throw new RpcError("bad_value");
    } else if (s.kind === "boolean") {
      if (typeof value !== "boolean") throw new RpcError("bad_value");
    } else {
      if (typeof value !== "string" || value.length > (s.maxValue ?? 200)) throw new RpcError("bad_value");
    }

    await db.transaction(async (tx) => {
      await tx
        .update(siteSettings)
        .set({ value, updatedBy: me, updatedAt: new Date() })
        .where(eq(siteSettings.key, key));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "setting.set",
        targetType: "setting",
        targetId: key,
        details: { from: s.value, to: value },
      });
    });
    return { key, value };
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminRemoveVideo(userId: string | null, videoId: string, reason = "") {
  try {
    const me = await requireAdmin(userId);
    if (!UUID_RE.test(videoId)) throw new RpcError("not_found");
    const [v] = await db.select().from(videos).where(eq(videos.id, videoId)).limit(1);
    if (!v) throw new RpcError("not_found");

    await db.transaction(async (tx) => {
      await tx
        .update(videos)
        .set({ removedAt: new Date(), removedBy: me, removedReason: reason.slice(0, 200) || null })
        .where(eq(videos.id, videoId));
      await tx
        .update(reports)
        .set({ status: "actioned", resolvedAt: new Date(), resolvedBy: me })
        .where(and(eq(reports.videoId, videoId), eq(reports.status, "open")));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "video.remove",
        targetType: "video",
        targetId: videoId,
        details: reason ? { reason } : {},
      });
    });
    invalidateVideoMediaCache(videoId);
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminRestoreVideo(userId: string | null, videoId: string) {
  try {
    const me = await requireAdmin(userId);
    if (!UUID_RE.test(videoId)) throw new RpcError("not_found");
    await db.transaction(async (tx) => {
      await tx
        .update(videos)
        .set({ removedAt: null, removedBy: null, removedReason: null })
        .where(eq(videos.id, videoId));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "video.restore",
        targetType: "video",
        targetId: videoId,
        details: {},
      });
    });
    invalidateVideoMediaCache(videoId);
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminRemoveComment(userId: string | null, commentId: string) {
  try {
    const me = await requireAdmin(userId);
    if (!UUID_RE.test(commentId)) throw new RpcError("not_found");
    await db.transaction(async (tx) => {
      await tx.update(comments).set({ removedAt: new Date() }).where(eq(comments.id, commentId));
      await tx
        .update(reports)
        .set({ status: "actioned", resolvedAt: new Date(), resolvedBy: me })
        .where(and(eq(reports.commentId, commentId), eq(reports.status, "open")));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "comment.remove",
        targetType: "comment",
        targetId: commentId,
        details: {},
      });
    });
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminDismissReport(userId: string | null, reportId: string) {
  try {
    const me = await requireAdmin(userId);
    if (!UUID_RE.test(reportId)) throw new RpcError("not_found");
    await db.transaction(async (tx) => {
      await tx
        .update(reports)
        .set({ status: "dismissed", resolvedAt: new Date(), resolvedBy: me })
        .where(eq(reports.id, reportId));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "report.dismiss",
        targetType: "report",
        targetId: reportId,
        details: {},
      });
    });
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminBanUser(userId: string | null, targetId: string, reason = "") {
  try {
    const me = await requireAdmin(userId);
    if (!UUID_RE.test(targetId)) throw new RpcError("not_found");
    if (me === targetId) throw new RpcError("self");
    const [isTargetAdmin] = await db.select().from(admins).where(eq(admins.userId, targetId)).limit(1);
    if (isTargetAdmin) throw new RpcError("is_admin");

    await db.transaction(async (tx) => {
      await tx
        .update(profiles)
        .set({ bannedAt: new Date(), bannedBy: me, bannedReason: reason.slice(0, 200) || null })
        .where(eq(profiles.id, targetId));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "account.ban",
        targetType: "account",
        targetId,
        details: reason ? { reason } : {},
      });
    });
    invalidateVideoMediaCache();
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminUnbanUser(userId: string | null, targetId: string) {
  try {
    const me = await requireAdmin(userId);
    if (!UUID_RE.test(targetId)) throw new RpcError("not_found");
    await db.transaction(async (tx) => {
      await tx
        .update(profiles)
        .set({ bannedAt: null, bannedBy: null, bannedReason: null })
        .where(eq(profiles.id, targetId));
      await tx.insert(adminLog).values({
        actorId: me,
        action: "account.unban",
        targetType: "account",
        targetId,
        details: {},
      });
    });
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}

export async function adminSetMark(
  userId: string | null,
  targetId: string,
  mark: "verified" | "invited",
  on: boolean,
) {
  try {
    const me = await requireAdmin(userId);
    if (!UUID_RE.test(targetId)) throw new RpcError("not_found");
    await db.transaction(async (tx) => {
      await tx
        .update(profiles)
        .set(mark === "verified" ? { verified: on } : { invited: on })
        .where(eq(profiles.id, targetId));
      await tx.insert(adminLog).values({
        actorId: me,
        action: mark === "verified" ? "account.verified" : "account.invited",
        targetType: "account",
        targetId,
        details: { on },
      });
    });
    return true;
  } catch (error) {
    return wrapDbError(error);
  }
}
