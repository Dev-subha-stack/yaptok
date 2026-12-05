"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Avatar } from "@/components/Avatar";
import { CheckIcon, CloseIcon, FlagIcon, HeartIcon, PlusIcon, TrashIcon, VerifiedIcon } from "@/components/icons";
import { EmojiGifPicker, type GifPick } from "@/components/rich/EmojiGifPicker";
import { RichText } from "@/components/rich/RichText";
import { compactCount, socialErrorText, timeAgo } from "@/lib/feed/format";
import { readAuthor, type Clip, type ClipAuthor } from "@/lib/feed/types";
import { callRpc, loginUrl } from "@/lib/social/client";
import { useFeed } from "@/lib/store/feed";
import { useFlag, useSession } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";
import { ReportSheet } from "./ReportSheet";
import { Sheet } from "./Sheet";
import { useFollow } from "./useSocial";

type Comment = {
  id: string;
  parentId: string | null;
  body: string;
  gifUrl: string | null;
  emojiMap?: Record<string, string>;
  createdAt: string;
  likeCount: number;
  replyCount: number;
  liked: boolean;
  author: ClipAuthor;
  authorFollowing?: boolean;
  authorFollowsYou?: boolean;
  isSelf?: boolean;
  mine: boolean;
};

export const COMMENT_MAX = 500;

function readEmojiMap(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === "string" && val) out[k] = val;
  }
  return out;
}

function readComments(value: unknown): Comment[] {
  if (!Array.isArray(value)) return [];
  const out: Comment[] = [];
  for (const row of value as Record<string, unknown>[]) {
    const author = readAuthor(row?.author);
    if (!author || typeof row.id !== "string" || typeof row.body !== "string") continue;
    const emojiMap = readEmojiMap(row.emoji_map);
    out.push({
      id: row.id,
      parentId: typeof row.parent_id === "string" ? row.parent_id : null,
      body: row.body,
      gifUrl: typeof row.gif_url === "string" && row.gif_url ? row.gif_url : null,
      ...(Object.keys(emojiMap).length > 0 ? { emojiMap } : {}),
      createdAt: String(row.created_at ?? ""),
      likeCount: Math.max(0, Number(row.like_count) || 0),
      replyCount: Math.max(0, Number(row.reply_count) || 0),
      liked: row.liked === true,
      author,
      ...(typeof row.author_following === "boolean" ? { authorFollowing: row.author_following } : {}),
      ...(typeof row.author_follows_you === "boolean" ? { authorFollowsYou: row.author_follows_you } : {}),
      isSelf: row.is_self === true,
      mine: row.mine === true,
    });
  }
  return out;
}

/**
 * The comment drawer of one clip: newest first, a box to write one, delete
 * for your own comments (and any comment on your own clip), report for the
 * rest. With the comment_threads flag: a heart on every comment, Reply, and
 * the replies of a comment open under it. Supports custom emojis & GifSnap GIFs.
 */
export function CommentsSheet({ clip, signedIn, followsOn = false }: { clip: Clip; signedIn: boolean; followsOn?: boolean }) {
  const openSheet = useFeed((s) => s.openSheet);
  const patch = useFeed((s) => s.patch);
  const enabled = useSession((s) => s.settings.commentsEnabled);
  const reports = useFlag("reports");
  const threads = useFlag("comment_threads");
  const followsFlag = useFlag("follows");
  const follows = followsFlag || followsOn;
  const hashtagPages = useFlag("hashtags");
  const toggleFollow = useFollow(signedIn, `/v/${clip.id}`);
  const [items, setItems] = useState<Comment[] | null>(null);
  /** Replies by the id of the comment they hang under, once opened. */
  const [replies, setReplies] = useState<Record<string, Comment[]>>({});
  const [justFollowedAuthors, setJustFollowedAuthors] = useState<Record<string, boolean>>({});
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [text, setText] = useState("");
  const [pendingGif, setPendingGif] = useState<GifPick | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = useCallback(() => openSheet(null), [openSheet]);

  useEffect(() => {
    let cancelled = false;
    void callRpc("video_comments", { p_video: clip.id, p_limit: 50 }).then((res) => {
      if (cancelled) return;
      if (res.ok) setItems(readComments(res.data));
      else {
        setItems([]);
        setError(socialErrorText(res.code));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [clip.id]);

  /** Changes one comment wherever it is shown. */
  const change = (id: string, fn: (c: Comment) => Comment) => {
    setItems((list) => (list ?? []).map((c) => (c.id === id ? fn(c) : c)));
    setReplies((all) => Object.fromEntries(Object.entries(all).map(([k, list]) => [k, list.map((c) => (c.id === id ? fn(c) : c))])));
  };

  async function openReplies(parent: Comment) {
    const res = await callRpc("comment_replies", { p_comment: parent.id });
    if (!res.ok) return setError(socialErrorText(res.code));
    setReplies((all) => ({ ...all, [parent.id]: readComments(res.data) }));
  }

  function insertText(snippet: string) {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const prefix = start > 0 && !/\s$/.test(text.slice(0, start)) ? " " : "";
    const next = (text.slice(0, start) + prefix + snippet + text.slice(end)).slice(0, COMMENT_MAX);
    setText(next);
    requestAnimationFrame(() => input.current?.focus());
  }

  async function post(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if ((!body && !pendingGif) || busy) return;
    setBusy(true);
    setError(null);
    const parent = replyTo ? (replyTo.parentId ?? replyTo.id) : null;
    const res = await callRpc("add_comment", {
      p_video: clip.id,
      p_body: body,
      p_parent: parent,
      p_gif: pendingGif?.url ?? null,
    });
    setBusy(false);
    if (!res.ok) return setError(socialErrorText(res.code));
    const [made] = readComments([res.data]);
    if (made && parent) {
      setReplies((all) => ({ ...all, [parent]: [...(all[parent] ?? []), made] }));
      change(parent, (c) => ({ ...c, replyCount: c.replyCount + 1 }));
    } else if (made) setItems((list) => [made, ...(list ?? [])]);
    setText("");
    setPendingGif(null);
    setReplyTo(null);
    patch(clip.id, { commentCount: clip.commentCount + 1 });
  }

  async function remove(c: Comment) {
    const res = await callRpc("delete_comment", { p_comment: c.id });
    if (!res.ok) return setError(socialErrorText(res.code));
    // A comment takes its replies with it.
    const gone = 1 + (c.parentId ? 0 : c.replyCount);
    if (c.parentId) {
      setReplies((all) => ({ ...all, [c.parentId!]: (all[c.parentId!] ?? []).filter((r) => r.id !== c.id) }));
      change(c.parentId, (p) => ({ ...p, replyCount: Math.max(0, p.replyCount - 1) }));
    } else setItems((list) => (list ?? []).filter((x) => x.id !== c.id));
    patch(clip.id, { commentCount: Math.max(0, clip.commentCount - gone) });
  }

  function like(c: Comment) {
    if (!signedIn) return;
    const want = !c.liked;
    change(c.id, (x) => ({ ...x, liked: want, likeCount: Math.max(0, x.likeCount + (want ? 1 : -1)) }));
    void callRpc<{ liked: boolean; like_count: number }>("toggle_comment_like", { p_comment: c.id, p_on: want }).then((res) => {
      if (res.ok) change(c.id, (x) => ({ ...x, liked: res.data.liked === true, likeCount: Number(res.data.like_count) || 0 }));
      else {
        change(c.id, (x) => ({ ...x, liked: c.liked, likeCount: c.likeCount }));
        setError(socialErrorText(res.code));
      }
    });
  }

  async function followCommenter(c: Comment) {
    const authorId = c.author.id;
    const setAuthorFollowed = (val: boolean) => {
      setItems((list) => (list ?? []).map((x) => (x.author.id === authorId ? { ...x, authorFollowing: val } : x)));
      setReplies((all) =>
        Object.fromEntries(
          Object.entries(all).map(([k, list]) => [
            k,
            list.map((x) => (x.author.id === authorId ? { ...x, authorFollowing: val } : x)),
          ]),
        ),
      );
    };
    if (signedIn) {
      setJustFollowedAuthors((prev) => ({ ...prev, [authorId]: true }));
    }
    let mutual = c.authorFollowsYou === true;
    const ok = await toggleFollow(authorId, false, (now, _count, fy) => {
      if (typeof fy === "boolean") mutual = fy;
      setAuthorFollowed(now);
    });
    if (!ok) {
      setJustFollowedAuthors((prev) => ({ ...prev, [authorId]: false }));
      return;
    }
    setTimeout(() => {
      setJustFollowedAuthors((prev) => ({ ...prev, [authorId]: false }));
    }, 850);
    useUi
      .getState()
      .showToast(
        mutual ? `You and @${c.author.username} are now friends` : `Following @${c.author.username}`,
      );
  }

  if (reporting) return <ReportSheet target={{ type: "comment", id: reporting }} onClose={() => setReporting(null)} />;

  const row = (c: Comment, small: boolean) => {
    const showFollowPlus =
      follows &&
      !c.isSelf &&
      c.authorFollowing !== undefined &&
      (!c.authorFollowing || justFollowedAuthors[c.author.id]);
    const followedJustNow = justFollowedAuthors[c.author.id] === true;

    return (
      <div className="flex items-start gap-2.5" data-comment={c.id}>
        <div className="relative shrink-0">
          <Link href={`/@${c.author.username}`} className="block rounded-full">
            <Avatar name={c.author.displayName} url={c.author.avatarUrl} size={small ? 26 : 32} />
          </Link>
          {showFollowPlus && (
            <button
              type="button"
              aria-label={`Follow @${c.author.username}`}
              title={`Follow @${c.author.username}`}
              onClick={() => void followCommenter(c)}
              className={`juicy-btn anim-pop absolute -bottom-1 left-1/2 grid h-4 w-4 -translate-x-1/2 place-items-center rounded-full ring-2 ring-[var(--surface)] ${
                followedJustNow ? "bg-white text-[var(--brand)]" : "bg-[var(--brand)] text-white hover:scale-110"
              }`}
            >
              {followedJustNow ? <CheckIcon className="h-2.5 w-2.5" /> : <PlusIcon className="h-2.5 w-2.5" />}
            </button>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1 text-[12.5px] leading-4 text-text-2">
            <Link href={`/@${c.author.username}`} className="font-medium text-text hover:underline">
              @{c.author.username}
            </Link>
            {c.author.verified && <VerifiedIcon className="h-3.5 w-3.5" />}
            <span>· {timeAgo(c.createdAt)}</span>
          </p>
          {c.body && (
            <p className="mt-0.5 break-words text-[13.5px] leading-[1.35] text-text">
              <RichText text={c.body} emojiMap={c.emojiMap} linkHashtags={hashtagPages} />
            </p>
          )}
          {c.gifUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- GifSnap animated GIF
            <img
              src={c.gifUrl}
              alt="GIF"
              loading="lazy"
              className="mt-1.5 max-h-[136px] max-w-[180px] rounded-xl border border-divider bg-hover object-contain"
            />
          )}
          <p className="mt-1 flex items-center gap-3.5 text-[12px] font-medium text-text-2">
            {threads && signedIn && enabled && (
              <button
                type="button"
                data-reply
                onClick={() => {
                  setReplyTo(c);
                  input.current?.focus();
                }}
                className="hover:text-text"
              >
                Reply
              </button>
            )}
            {c.mine || clip.mine ? (
              <button type="button" aria-label="Delete comment" onClick={() => void remove(c)} className="hover:text-text">
                <TrashIcon className="h-3.5 w-3.5" />
              </button>
            ) : (
              reports &&
              signedIn && (
                <button type="button" aria-label="Report comment" onClick={() => setReporting(c.id)} className="hover:text-text">
                  <FlagIcon className="h-3.5 w-3.5" />
                </button>
              )
            )}
          </p>
        </div>
        {threads && (
          <button
            type="button"
            aria-label={c.liked ? "Unlike comment" : "Like comment"}
            aria-pressed={c.liked}
            data-comment-like
            onClick={() => like(c)}
            disabled={!signedIn}
            className="juicy-btn flex w-7 shrink-0 flex-col items-center gap-0.5 pt-0.5 text-[11px] text-text-2 disabled:opacity-60"
          >
            <HeartIcon className={`h-4 w-4 transition-transform duration-200 ${c.liked ? "anim-pop text-[var(--brand)]" : "text-text-3"}`} />
            {c.likeCount > 0 && compactCount(c.likeCount)}
          </button>
        )}
      </div>
    );
  };

  return (
    <Sheet title={`Comments (${clip.commentCount})`} onClose={close} tall>
      <ul className="thin-scroll min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-3.5 py-3" data-comments>
        {items === null && <li className="text-[14px] text-text-2">Loading comments</li>}
        {items?.length === 0 && !error && <li className="py-8 text-center text-[14px] text-text-2">No comments yet. Say something nice.</li>}
        {items?.map((c, idx) => (
          <li key={c.id} className="anim-fade-up" style={{ animationDelay: `${Math.min(idx, 10) * 25}ms` }}>
            {row(c, false)}
            {threads && c.replyCount > 0 && !replies[c.id] && (
              <button type="button" data-open-replies onClick={() => void openReplies(c)} className="ml-10 mt-1 text-[12px] font-medium text-text-2 hover:text-text">
                View {c.replyCount} {c.replyCount === 1 ? "reply" : "replies"}
              </button>
            )}
            {replies[c.id] && replies[c.id].length > 0 && (
              <ul className="ml-10 mt-2.5 space-y-3" data-replies>
                {replies[c.id].map((r) => (
                  <li key={r.id}>{row(r, true)}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="px-3.5 pb-1 text-[13px] text-error">
          {error}
        </p>
      )}
      <div className="relative shrink-0 border-t border-divider px-3 py-2.5 pb-[max(10px,env(safe-area-inset-bottom))]">
        {!enabled ? (
          <p className="py-2 text-center text-[14px] text-text-2" data-comments-paused>
            Comments are paused right now.
          </p>
        ) : !signedIn ? (
          <Link href={loginUrl(`/v/${clip.id}`)} className="btn-primary w-full">
            Sign in to comment
          </Link>
        ) : (
          <>
            {replyTo && (
              <p className="mb-2 flex items-center justify-between text-[12px] text-text-2" data-replying>
                <span>Replying to @{replyTo.author.username}</span>
                <button type="button" onClick={() => setReplyTo(null)} className="font-medium hover:text-text">
                  Cancel
                </button>
              </p>
            )}
            {pendingGif && (
              <div className="mb-2 flex items-center gap-2 rounded-xl border border-divider bg-hover p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- pending GifSnap preview */}
                <img src={pendingGif.previewUrl} alt={pendingGif.title} className="h-12 w-16 rounded-lg object-cover" />
                <span className="flex-1 truncate text-[12px] text-text-2">GIF attached</span>
                <button
                  type="button"
                  aria-label="Remove attached GIF"
                  onClick={() => setPendingGif(null)}
                  className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-surface hover:text-text"
                >
                  <CloseIcon className="h-4 w-4" />
                </button>
              </div>
            )}
            {(() => {
              const tagMatch = /(?:^|\s)#([A-Za-z0-9_]{0,24})$/.exec(text);
              if (!tagMatch) return null;
              const typed = tagMatch[1].toLowerCase();
              const baseTags = clip.hashtags.filter((t) => !typed || t.toLowerCase().startsWith(typed));
              const suggestions = [
                ...(typed && !baseTags.includes(typed) ? [typed] : []),
                ...baseTags,
              ].slice(0, 5);
              if (suggestions.length === 0) return null;
              return (
                <div className="mb-2 flex flex-wrap items-center gap-1.5" data-hashtag-suggestions>
                  {suggestions.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        const replaced = text.replace(/#([A-Za-z0-9_]{0,24})$/, `#${tag} `).slice(0, COMMENT_MAX);
                        setText(replaced);
                        requestAnimationFrame(() => input.current?.focus());
                      }}
                      className="rounded-full border border-divider bg-hover px-2.5 py-0.5 text-[12px] font-medium text-[var(--link)] hover:border-[var(--brand)]"
                    >
                      #{tag}
                    </button>
                  ))}
                </div>
              );
            })()}
            <form onSubmit={post} className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center rounded-full border border-[var(--input-border)] bg-[var(--input-bg)] pl-3.5 pr-1 focus-within:border-[var(--focus)]">
                <input
                  ref={input}
                  aria-label={replyTo ? "Write a reply" : "Add a comment"}
                  placeholder={replyTo ? "Write a reply..." : "Add a comment..."}
                  className="h-9 min-w-0 flex-1 bg-transparent text-[14px] text-text placeholder:text-text-2 focus:outline-none"
                  maxLength={COMMENT_MAX}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
                <EmojiGifPicker
                  signedIn={signedIn}
                  allowGif
                  compact
                  docked
                  gifMode="attachment"
                  placement="top"
                  align="right"
                  onSelectText={insertText}
                  onSelectGif={(g) => setPendingGif(g)}
                />
              </div>
              <button type="submit" disabled={busy || (!text.trim() && !pendingGif)} className="btn-primary !h-9 shrink-0 !px-3.5 !text-[13px]">
                Post
              </button>
            </form>
          </>
        )}
      </div>
    </Sheet>
  );
}
