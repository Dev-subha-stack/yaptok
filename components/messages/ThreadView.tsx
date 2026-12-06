"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Avatar } from "@/components/Avatar";
import { FollowButton } from "@/components/FollowButton";
import {
  CloseIcon,
  EditIcon,
  PaletteIcon,
  PlayIcon,
  PlusIcon,
  ReplyIcon,
  SmileIcon,
  TrashIcon,
  VerifiedIcon,
} from "@/components/icons";
import { EmojiGifPicker, type GifPick } from "@/components/rich/EmojiGifPicker";
import { RichText } from "@/components/rich/RichText";
import { NotifySoundsToggle } from "@/components/settings/NotifySoundsToggle";
import type { Creator } from "@/lib/discover/types";
import { socialErrorText, timeAgo } from "@/lib/feed/format";
import { DEFAULT_THEME_OVERLAY, chatBackdropImages, contrastTextForHex, type ChatTheme } from "@/lib/social/chat-theme";
import { callRpc } from "@/lib/social/client";
import {
  MESSAGE_MAX,
  mergeMessages,
  readMessage,
  readReactions,
  readThread,
  type Message,
  type MessageReaction,
} from "@/lib/social/messages";
import { playNotificationSound } from "@/lib/sound";
import { useEmojis } from "@/lib/store/emojis";
import { useFlag, useSession } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";
import { ChatThemeSheet } from "./ChatThemeSheet";

/** How often an open conversation asks for new messages, in ms. */
const POLL_MS = 4000;
const QUICK_REACTIONS = ["❤️", "😂", "😮", "😢", "🔥", "👍"];

function toggleLocalReactions(
  current: MessageReaction[] | undefined,
  emoji: string,
  imageUrl: string | null,
): MessageReaction[] {
  const list = [...(current ?? [])].map((r) => ({ ...r }));
  const mineIdx = list.findIndex((r) => r.mine);
  const targetIdx = list.findIndex((r) => r.emoji === emoji);

  if (mineIdx !== -1 && list[mineIdx].emoji === emoji) {
    list[mineIdx].count -= 1;
    list[mineIdx].mine = false;
    return list.filter((r) => r.count > 0);
  }

  if (mineIdx !== -1) {
    list[mineIdx].count -= 1;
    list[mineIdx].mine = false;
  }

  if (targetIdx !== -1) {
    list[targetIdx].count += 1;
    list[targetIdx].mine = true;
  } else {
    list.push({ emoji, imageUrl, count: 1, mine: true });
  }

  return list.filter((r) => r.count > 0);
}

function countIncomingReactions(list: Message[]): number {
  let total = 0;
  for (const m of list) {
    for (const r of m.reactions ?? []) {
      if (!r.mine) total += r.count;
      else if (r.count > 1) total += r.count - 1;
    }
  }
  return total;
}

/**
 * One conversation: oldest first, yours on the right, supporting replies,
 * inline edits, reactions, unsending, GIFs, custom emojis, custom chat themes,
 * notification sounds, and vertical shared clip cards.
 */
export function ThreadView({
  person,
  initial,
  initialTheme = null,
  followsOn: followsAtLoad = false,
}: {
  person: Creator;
  initial: Message[];
  initialTheme?: ChatTheme | null;
  followsOn?: boolean;
}) {
  const [messages, setMessages] = useState(initial);
  const [chatTheme, setChatTheme] = useState<ChatTheme | null>(initialTheme);
  const [themeOpen, setThemeOpen] = useState(false);
  const [text, setText] = useState("");
  const [pendingGif, setPendingGif] = useState<GifPick | null>(null);
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [reactPickerId, setReactPickerId] = useState<number | null>(null);
  const [showCustomReactFor, setShowCustomReactFor] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const end = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);
  const prevLastIdRef = useRef<number | null>(initial[initial.length - 1]?.id ?? null);
  const prevCountRef = useRef<number>(initial.length);
  const maxServerIdRef = useRef<number>(
    initial.reduce((max, m) => (m.id > max ? m.id : max), 0),
  );
  const incomingReactRef = useRef<number>(countIncomingReactions(initial));
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useUi((s) => s.showToast);
  const userId = useSession((s) => s.user?.id ?? null);
  const followsFlag = useFlag("follows");
  const followsOn = followsFlag || followsAtLoad;
  const customEmojis = useEmojis((s) => s.items);
  const loadEmojis = useEmojis((s) => s.load);

  const lastId = messages[messages.length - 1]?.id ?? null;

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
    window.dispatchEvent(new Event("yaptok:unread-refresh"));
  }, []);

  useEffect(() => {
    const addedAtEnd =
      messages.length > prevCountRef.current || (lastId !== null && lastId !== prevLastIdRef.current);
    prevCountRef.current = messages.length;
    prevLastIdRef.current = lastId;
    if (addedAtEnd) {
      end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
    }
  }, [messages.length, lastId]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return;
      void callRpc("dm_thread", { p_username: person.username }).then((res) => {
        const thread = res.ok ? readThread(res.data) : null;
        if (!thread) return;
        const fresh = thread.messages;
        const prevMaxId = maxServerIdRef.current;
        const hasNewIncoming = fresh.some((m) => m.id > prevMaxId && !m.mine);
        const nextMaxId = fresh.reduce((max, m) => (m.id > max ? m.id : max), prevMaxId);
        const nextIncomingReacts = countIncomingReactions(fresh);

        if (hasNewIncoming) {
          playNotificationSound("dm");
        } else if (nextIncomingReacts > incomingReactRef.current) {
          playNotificationSound("notify");
        }
        maxServerIdRef.current = nextMaxId;
        incomingReactRef.current = nextIncomingReacts;
        setMessages((have) => mergeMessages(have, fresh));
      });
    }, POLL_MS);
    return () => clearInterval(t);
  }, [person.username]);

  useEffect(() => {
    if (reactPickerId === null) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-reaction-popover]")) {
        setReactPickerId(null);
        setShowCustomReactFor(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setReactPickerId(null);
        setShowCustomReactFor(null);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [reactPickerId]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  function insertText(snippet: string) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const endPos = el?.selectionEnd ?? text.length;
    const prefix = start > 0 && !/\s$/.test(text.slice(0, start)) ? " " : "";
    const next = (text.slice(0, start) + prefix + snippet + text.slice(endPos)).slice(0, MESSAGE_MAX);
    setText(next);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function insertEditText(snippet: string) {
    const el = editInputRef.current;
    const start = el?.selectionStart ?? editText.length;
    const endPos = el?.selectionEnd ?? editText.length;
    const prefix = start > 0 && !/\s$/.test(editText.slice(0, start)) ? " " : "";
    const next = (editText.slice(0, start) + prefix + snippet + editText.slice(endPos)).slice(0, MESSAGE_MAX);
    setEditText(next);
    requestAnimationFrame(() => editInputRef.current?.focus());
  }

  function jumpToMessage(id: number) {
    const el = document.getElementById(`dm-msg-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(id);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightedId(null), 1400);
  }

  function startReply(m: Message) {
    setEditingId(null);
    setConfirmDeleteId(null);
    setReactPickerId(null);
    setReplyingTo(m);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function startEdit(m: Message) {
    if (!m.mine || m.pending || !m.body.trim()) return;
    setReplyingTo(null);
    setConfirmDeleteId(null);
    setReactPickerId(null);
    setEditingId(m.id);
    setEditText(m.body);
    requestAnimationFrame(() => editInputRef.current?.focus());
  }

  async function saveEdit(e: FormEvent, m: Message) {
    e.preventDefault();
    const trimmed = editText.trim();
    if (!trimmed || editBusy) return;
    if (trimmed === m.body) {
      setEditingId(null);
      return;
    }

    setEditBusy(true);
    const prevBody = m.body;
    const prevEditedAt = m.editedAt ?? null;
    const prevEmojiMap = m.emojiMap;

    setMessages((have) =>
      have.map((row) =>
        row.id === m.id ? { ...row, body: trimmed, editedAt: new Date().toISOString() } : row,
      ),
    );
    setEditingId(null);

    const res = await callRpc<{ id?: number; body?: string; emoji_map?: Record<string, string>; edited_at?: string }>(
      "edit_message",
      { p_id: m.id, p_body: trimmed },
    );

    setEditBusy(false);
    if (!res.ok || !res.data || typeof res.data.body !== "string") {
      setMessages((have) =>
        have.map((row) =>
          row.id === m.id ? { ...row, body: prevBody, editedAt: prevEditedAt, emojiMap: prevEmojiMap } : row,
        ),
      );
      showToast(socialErrorText(res.ok ? null : res.code));
      return;
    }

    setMessages((have) =>
      have.map((row) =>
        row.id === m.id
          ? {
              ...row,
              body: res.data.body!,
              emojiMap: res.data.emoji_map ?? row.emojiMap,
              editedAt: res.data.edited_at ?? row.editedAt,
            }
          : row,
      ),
    );
  }

  async function removeMessage(m: Message) {
    if (!m.mine || m.pending) return;
    const snapshot = messages;
    setConfirmDeleteId(null);
    if (replyingTo?.id === m.id) setReplyingTo(null);
    if (editingId === m.id) setEditingId(null);
    setReactPickerId(null);

    setMessages((have) => have.filter((row) => row.id !== m.id));
    const res = await callRpc("delete_message", { p_id: m.id });
    if (!res.ok) {
      setMessages(snapshot);
      showToast(socialErrorText(res.code));
      return;
    }
    showToast("Message unsent");
  }

  async function toggleReaction(m: Message, emoji: string, customImageUrl: string | null = null) {
    if (m.pending) return;
    setReactPickerId(null);
    setShowCustomReactFor(null);
    const prevReactions = m.reactions;

    setMessages((have) =>
      have.map((row) =>
        row.id === m.id
          ? { ...row, reactions: toggleLocalReactions(row.reactions, emoji, customImageUrl) }
          : row,
      ),
    );

    const res = await callRpc<{ message_id?: number; reactions?: unknown }>("react_message", {
      p_id: m.id,
      p_emoji: emoji,
    });
    if (!res.ok || !res.data) {
      setMessages((have) =>
        have.map((row) => (row.id === m.id ? { ...row, reactions: prevReactions } : row)),
      );
      showToast(socialErrorText(res.ok ? null : res.code));
      return;
    }
    const nextReactions = readReactions(res.data.reactions);
    setMessages((have) =>
      have.map((row) => (row.id === m.id ? { ...row, reactions: nextReactions } : row)),
    );
  }

  async function send(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    const gif = pendingGif;
    const reply = replyingTo;
    if (!body && !gif) return;
    setError(null);
    setText("");
    setPendingGif(null);
    setReplyingTo(null);

    const temp: Message = {
      id: -Date.now(),
      body,
      gifUrl: gif?.url ?? null,
      createdAt: new Date().toISOString(),
      mine: true,
      video: null,
      hadVideo: false,
      ...(reply && !reply.pending
        ? {
            replyTo: {
              id: reply.id,
              deleted: false,
              body: reply.body,
              emojiMap: reply.emojiMap,
              gifUrl: reply.gifUrl,
              hadVideo: Boolean(reply.video) || reply.hadVideo,
              senderUsername: reply.mine ? "you" : person.username,
              mine: reply.mine,
            },
          }
        : {}),
      pending: true,
    };
    setMessages((have) => [...have, temp]);
    const res = await callRpc("send_message", {
      p_to: person.id,
      p_body: body,
      p_gif: gif?.url ?? null,
      p_reply_to: reply && !reply.pending ? reply.id : null,
    });
    const saved = res.ok ? readMessage(res.data) : null;
    setMessages((have) =>
      saved ? mergeMessages(have.filter((m) => m.id !== temp.id), [saved]) : have.filter((m) => m.id !== temp.id),
    );
    if (!saved) {
      setText(body);
      setPendingGif(gif);
      setReplyingTo(reply);
      setError(socialErrorText(res.ok ? null : res.code));
    }
  }

  const backdropStyle = chatTheme ? chatBackdropImages(chatTheme) : undefined;

  return (
    <div
      style={backdropStyle}
      className="relative mx-auto flex h-[calc(100dvh-var(--bottom-bar)-var(--banner,0px))] max-w-[640px] flex-col overflow-hidden transition-colors duration-300"
      data-thread={person.username}
    >
      {chatTheme?.bgImage && (
        <>
          <div
            aria-hidden
            data-thread-wallpaper
            className="pointer-events-none absolute inset-0 z-0 scale-105 bg-cover bg-center"
            style={{
              backgroundImage: `url(${chatTheme.bgImage})`,
              filter: chatTheme.bgBlur ? `blur(${chatTheme.bgBlur}px)` : undefined,
            }}
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-0"
            style={{ backgroundColor: `rgba(0, 0, 0, ${chatTheme.bgOverlay ?? DEFAULT_THEME_OVERLAY})` }}
          />
        </>
      )}
      <header
        className={`relative z-10 flex shrink-0 items-center justify-between gap-2 border-b py-3 pl-4 pr-14 desk:pr-4 ${
          chatTheme ? "border-white/10 bg-black/40 text-white backdrop-blur-md" : "border-divider"
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/messages"
            aria-label="Back to messages"
            className={`text-[14px] hover:underline ${chatTheme ? "text-white/80" : "text-text-2"}`}
          >
            Back
          </Link>
          <Link href={`/@${person.username}`} className="flex min-w-0 items-center gap-2">
            <Avatar name={person.displayName} url={person.avatarUrl} size={36} />
            <span className={`flex min-w-0 items-center gap-1 text-[15px] font-medium ${chatTheme ? "text-white" : "text-text"}`}>
              <span className="truncate">{person.displayName}</span>
              {person.verified && <VerifiedIcon className="h-4 w-4 shrink-0" />}
            </span>
          </Link>
          {followsOn && (
            <FollowButton
              targetId={person.id}
              username={person.username}
              initialFollowing={person.following === true}
              followsYou={person.followsYou === true}
              signedIn
              next={`/messages/${person.username}`}
              compact
              className="shrink-0"
            />
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <NotifySoundsToggle compact />
          <button
            type="button"
            aria-label="Customize chat theme"
            title="Chat theme"
            onClick={() => setThemeOpen(true)}
            data-chat-theme-btn
            className={`juicy-btn grid h-9 w-9 place-items-center rounded-full transition-colors ${
              chatTheme
                ? "bg-white/10 text-white hover:bg-white/20"
                : "text-text-2 hover:bg-hover hover:text-text"
            }`}
          >
            <span style={chatTheme ? { color: chatTheme.accent } : undefined}>
              <PaletteIcon className="h-[18px] w-[18px]" />
            </span>
          </button>
        </div>
      </header>

      <ol className="thin-scroll relative z-10 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4" data-messages>
        {messages.length === 0 && (
          <li className={`py-12 text-center text-[14px] ${chatTheme ? "text-white/70" : "text-text-2"}`}>
            Say hi to @{person.username}.
          </li>
        )}
        {messages.map((m) => {
          const isEditing = editingId === m.id;
          const isReactOpen = reactPickerId === m.id;
          const isConfirmDelete = confirmDeleteId === m.id;
          const myReaction = m.reactions?.find((r) => r.mine)?.emoji ?? null;

          return (
            <li
              key={m.id}
              id={`dm-msg-${m.id}`}
              className={`group/msg anim-fade-up flex scroll-mt-6 ${m.mine ? "justify-end" : "justify-start"}`}
              data-message={m.mine ? "mine" : "theirs"}
            >
              <div
                className={`relative max-w-[82%] rounded-2xl transition-shadow duration-300 ${
                  highlightedId === m.id ? "ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--page)]" : ""
                } ${m.pending ? "opacity-60" : ""}`}
              >
                {m.replyTo && (
                  <div className={`mb-1 flex flex-col ${m.mine ? "items-end" : "items-start"}`}>
                    <span className={`mb-0.5 text-[11px] ${chatTheme ? "text-white/65" : "text-text-3"}`}>
                      {m.mine
                        ? m.replyTo.mine
                          ? "You replied to yourself"
                          : `You replied to @${person.username}`
                        : m.replyTo.mine
                          ? `@${person.username} replied to you`
                          : `@${person.username} replied`}
                    </span>
                    <button
                      type="button"
                      onClick={() => !m.replyTo?.deleted && jumpToMessage(m.replyTo!.id)}
                      disabled={m.replyTo.deleted}
                      style={chatTheme ? { borderLeftColor: chatTheme.accent } : undefined}
                      className={`max-w-full rounded-xl border-l-2 border-[var(--brand)] px-2.5 py-1.5 text-left text-[12px] transition-colors disabled:cursor-default disabled:opacity-70 ${
                        chatTheme ? "bg-black/35 text-white/85 hover:bg-black/50" : "bg-hover/80 text-text-2 hover:bg-hover"
                      }`}
                    >
                      {m.replyTo.deleted ? (
                        <span className="italic">Original message unavailable</span>
                      ) : m.replyTo.body ? (
                        <span className="line-clamp-2 break-words">
                          <RichText text={m.replyTo.body} emojiMap={m.replyTo.emojiMap} />
                        </span>
                      ) : m.replyTo.gifUrl ? (
                        <span>GIF</span>
                      ) : m.replyTo.hadVideo ? (
                        <span>Shared clip</span>
                      ) : (
                        <span>Message</span>
                      )}
                    </button>
                  </div>
                )}

                <div className={`flex items-end gap-1.5 ${m.mine ? "flex-row-reverse" : "flex-row"}`}>
                  <div className="min-w-0">
                    {m.video ? (
                      <Link
                        href={`/v/${m.video.id}`}
                        prefetch={false}
                        data-message-clip
                        className={`group/clip relative mb-1 block w-[205px] overflow-hidden rounded-[20px] border border-white/10 bg-[#141416] shadow-lg transition-transform duration-200 hover:scale-[1.01] sm:w-[224px] ${
                          m.mine ? "ml-auto" : ""
                        }`}
                      >
                        <div className="relative aspect-[9/16] w-full bg-skeleton">
                          {m.video.thumbnailUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- covers come from media storage
                            <img
                              src={m.video.thumbnailUrl}
                              alt={m.video.caption || `Clip by @${m.video.username}`}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover/clip:scale-[1.03]"
                            />
                          ) : m.video.mediaUrl ? (
                            <video
                              src={`${m.video.mediaUrl}#t=0.1`}
                              preload="metadata"
                              muted
                              playsInline
                              className="pointer-events-none h-full w-full object-cover"
                            />
                          ) : (
                            <div className="grid h-full w-full place-items-center bg-gradient-to-br from-[#232329] via-[#17171c] to-[#0f0f12] text-white/40">
                              <PlayIcon className="h-10 w-10" />
                            </div>
                          )}

                          <div
                            aria-hidden
                            className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/75 via-black/30 to-transparent"
                          />
                          <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="shrink-0 rounded-full ring-1 ring-white/40">
                                <Avatar name={m.video.displayName} url={m.video.avatarUrl} size={22} />
                              </span>
                              <span className="truncate text-[12px] font-semibold text-white drop-shadow">
                                @{m.video.username}
                              </span>
                              {m.video.verified && <VerifiedIcon className="h-3.5 w-3.5 shrink-0" />}
                            </div>
                            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm">
                              <PlayIcon className="h-3 w-3 translate-x-[0.5px]" />
                            </span>
                          </div>

                          <div
                            aria-hidden
                            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/85 via-black/35 to-transparent"
                          />
                          <div className="absolute inset-x-3 bottom-2.5">
                            {m.video.caption ? (
                              <p className="line-clamp-2 text-[12px] leading-4 text-white/95 drop-shadow">
                                <RichText text={m.video.caption} onVideo />
                              </p>
                            ) : (
                              <p className="text-[12px] font-medium text-white/80 drop-shadow">Watch clip</p>
                            )}
                          </div>
                        </div>
                      </Link>
                    ) : (
                      m.hadVideo && <p className="mb-1 rounded-xl bg-hover px-3 py-2 text-[13px] text-text-2">This clip is not available any more.</p>
                    )}

                    {m.gifUrl && (
                      // eslint-disable-next-line @next/next/no-img-element -- GifSnap animated GIF
                      <img
                        src={m.gifUrl}
                        alt="GIF"
                        loading="lazy"
                        className={`mb-1 max-h-[200px] max-w-[230px] rounded-2xl border border-divider bg-hover object-contain ${
                          m.mine ? "ml-auto" : ""
                        }`}
                      />
                    )}

                    {isEditing ? (
                      <form onSubmit={(e) => void saveEdit(e, m)} className="w-[260px] max-w-full space-y-2 rounded-2xl border border-divider bg-surface p-2.5 sm:w-[300px]">
                        <div className="flex items-center gap-1">
                          <EmojiGifPicker
                            signedIn
                            allowGif={false}
                            placement="top"
                            align={m.mine ? "right" : "left"}
                            onSelectText={insertEditText}
                          />
                          <input
                            ref={editInputRef}
                            aria-label="Edit message"
                            value={editText}
                            maxLength={MESSAGE_MAX}
                            onChange={(e) => setEditText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Escape") setEditingId(null);
                            }}
                            className="field !h-9 flex-1 text-[14px]"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="h-8 rounded-full px-3 text-[12px] font-medium text-text-2 hover:bg-hover hover:text-text"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={!editText.trim() || editBusy}
                            className="btn-primary !h-8 !px-3.5 text-[12px]"
                          >
                            {editBusy ? "Saving" : "Save"}
                          </button>
                        </div>
                      </form>
                    ) : (
                      m.body && (
                        <div
                          style={
                            chatTheme
                              ? m.mine
                                ? { backgroundColor: chatTheme.myBubble, color: chatTheme.myText }
                                : { backgroundColor: chatTheme.theirBubble, color: chatTheme.theirText }
                              : undefined
                          }
                          className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-[15px] leading-5 shadow-sm ${
                            chatTheme
                              ? ""
                              : m.mine
                                ? "bg-[var(--brand-strong)] text-white"
                                : "bg-hover text-text"
                          }`}
                        >
                          <RichText text={m.body} emojiMap={m.emojiMap} />
                        </div>
                      )
                    )}
                  </div>

                  {!m.pending && !isEditing && (
                    <div
                      className={`relative flex shrink-0 items-center gap-0.5 transition-opacity ${
                        isReactOpen || isConfirmDelete
                          ? "opacity-100"
                          : "opacity-80 sm:opacity-0 sm:group-hover/msg:opacity-100 sm:group-focus-within/msg:opacity-100"
                      }`}
                    >
                      <button
                        type="button"
                        aria-label="React to message"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          setShowCustomReactFor(null);
                          setReactPickerId((id) => (id === m.id ? null : m.id));
                        }}
                        className="grid h-8 w-8 place-items-center rounded-full text-text-3 hover:bg-hover hover:text-text"
                      >
                        <SmileIcon className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Reply to message"
                        onClick={() => startReply(m)}
                        className="grid h-8 w-8 place-items-center rounded-full text-text-3 hover:bg-hover hover:text-text"
                      >
                        <ReplyIcon className="h-4 w-4" />
                      </button>
                      {m.mine && m.body.trim().length > 0 && (
                        <button
                          type="button"
                          aria-label="Edit message"
                          onClick={() => startEdit(m)}
                          className="grid h-8 w-8 place-items-center rounded-full text-text-3 hover:bg-hover hover:text-text"
                        >
                          <EditIcon className="h-4 w-4" />
                        </button>
                      )}
                      {m.mine && !isConfirmDelete && (
                        <button
                          type="button"
                          aria-label="Delete message"
                          onClick={() => {
                            setReactPickerId(null);
                            setConfirmDeleteId(m.id);
                          }}
                          className="grid h-8 w-8 place-items-center rounded-full text-text-3 hover:bg-hover hover:text-error"
                        >
                          <TrashIcon className="h-4 w-4" />
                        </button>
                      )}
                      {m.mine && isConfirmDelete && (
                        <div className="flex items-center gap-1 rounded-full border border-divider bg-surface px-1.5 py-0.5 shadow-md">
                          <button
                            type="button"
                            onClick={() => void removeMessage(m)}
                            className="h-7 rounded-full bg-error px-2.5 text-[11px] font-semibold text-white"
                          >
                            Unsend
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 rounded-full px-2 text-[11px] text-text-2 hover:bg-hover hover:text-text"
                          >
                            Cancel
                          </button>
                        </div>
                      )}

                      {isReactOpen && (
                        <div
                          data-reaction-popover
                          style={{ boxShadow: "var(--menu-shadow)" }}
                          className={`anim-menu absolute bottom-10 z-30 w-max max-w-[268px] rounded-2xl border border-divider bg-surface p-1.5 ${
                            m.mine ? "right-0" : "left-0"
                          }`}
                        >
                          <div className="flex items-center gap-0.5">
                            {QUICK_REACTIONS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                aria-label={`React with ${emoji}`}
                                onClick={() => void toggleReaction(m, emoji)}
                                className={`grid h-9 w-9 place-items-center rounded-full text-[18px] transition-transform hover:scale-115 hover:bg-hover ${
                                  myReaction === emoji ? "bg-[var(--brand)]/20 ring-1 ring-[var(--brand)]" : ""
                                }`}
                              >
                                {emoji}
                              </button>
                            ))}
                            <button
                              type="button"
                              aria-label="More reactions"
                              onClick={() => {
                                void loadEmojis(userId);
                                setShowCustomReactFor((id) => (id === m.id ? null : m.id));
                              }}
                              className="grid h-9 w-9 place-items-center rounded-full text-text-2 hover:bg-hover hover:text-text"
                            >
                              <PlusIcon className="h-4 w-4" />
                            </button>
                          </div>

                          {showCustomReactFor === m.id && (
                            <div className="mt-1.5 max-h-36 overflow-y-auto border-t border-divider pt-1.5">
                              {customEmojis.length === 0 ? (
                                <p className="px-2 py-1 text-[11px] text-text-2">No custom emojis unlocked yet.</p>
                              ) : (
                                <div className="grid grid-cols-6 gap-1">
                                  {customEmojis.map((ce) => {
                                    const token = `:${ce.shortcode}:`;
                                    return (
                                      <button
                                        key={ce.id}
                                        type="button"
                                        title={token}
                                        aria-label={token}
                                        onClick={() => void toggleReaction(m, token, ce.imageUrl)}
                                        className={`grid h-8 w-8 place-items-center rounded-lg transition-transform hover:scale-110 hover:bg-hover ${
                                          myReaction === token ? "bg-[var(--brand)]/20 ring-1 ring-[var(--brand)]" : ""
                                        }`}
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element -- custom emoji */}
                                        <img src={ce.imageUrl} alt={token} className="h-5 w-5 object-contain" />
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {m.reactions && m.reactions.length > 0 && (
                  <div className={`mt-1 flex flex-wrap gap-1 ${m.mine ? "justify-end" : "justify-start"}`}>
                    {m.reactions.map((r) => (
                      <button
                        key={r.emoji}
                        type="button"
                        onClick={() => void toggleReaction(m, r.emoji, r.imageUrl)}
                        className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[12px] transition-transform active:scale-95 ${
                          r.mine
                            ? "border-[var(--brand)] bg-[var(--brand)]/15 text-text"
                            : "border-divider bg-surface text-text-2 hover:bg-hover"
                        }`}
                      >
                        {r.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- custom emoji reaction
                          <img src={r.imageUrl} alt={r.emoji} className="h-3.5 w-3.5 object-contain" />
                        ) : (
                          <span>{r.emoji}</span>
                        )}
                        {r.count > 1 && <span className="text-[11px] font-medium tabular-nums">{r.count}</span>}
                      </button>
                    ))}
                  </div>
                )}

                <p className={`mt-0.5 text-[11px] ${chatTheme ? "text-white/75" : "text-text-3"} ${m.mine ? "text-right" : ""}`}>
                  {m.pending ? "Sending" : timeAgo(m.createdAt)}
                  {m.editedAt && !m.pending ? " · Edited" : ""}
                </p>
              </div>
            </li>
          );
        })}
        <div ref={end} />
      </ol>

      {error && (
        <p role="alert" className="relative z-10 px-4 pb-1 text-[13px] text-error">
          {error}
        </p>
      )}
      <div
        className={`relative z-10 shrink-0 border-t p-3 pb-[max(12px,env(safe-area-inset-bottom))] ${
          chatTheme ? "border-white/10 bg-black/40 backdrop-blur-md" : "border-divider"
        }`}
      >
        {replyingTo && (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-divider bg-hover px-3 py-2">
            <span className="shrink-0 text-[var(--brand)]" style={chatTheme ? { color: chatTheme.accent } : undefined}>
              <ReplyIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-medium text-text-2">
                Replying to {replyingTo.mine ? "yourself" : `@${person.username}`}
              </p>
              <p className="truncate text-[12px] text-text-3">
                {replyingTo.body || (replyingTo.gifUrl ? "GIF" : replyingTo.video || replyingTo.hadVideo ? "Shared clip" : "Message")}
              </p>
            </div>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyingTo(null)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-text-2 hover:bg-surface hover:text-text"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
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
        <form onSubmit={send} className="flex items-center gap-1.5">
          <EmojiGifPicker
            signedIn
            allowGif
            gifMode="attachment"
            placement="top"
            align="left"
            onSelectText={insertText}
            onSelectGif={(g) => setPendingGif(g)}
          />
          <input
            ref={inputRef}
            aria-label="Message"
            placeholder="Message"
            className="field !h-11 !rounded-full text-[15px]"
            maxLength={MESSAGE_MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={!text.trim() && !pendingGif}
            style={
              chatTheme
                ? { backgroundColor: chatTheme.accent, color: contrastTextForHex(chatTheme.accent) }
                : undefined
            }
            className="btn-primary shrink-0"
          >
            Send
          </button>
        </form>
      </div>

      {themeOpen && (
        <ChatThemeSheet
          onClose={() => setThemeOpen(false)}
          currentTheme={chatTheme}
          partnerId={person.id}
          partnerUsername={person.username}
          onApply={(next) => setChatTheme(next)}
        />
      )}
    </div>
  );
}
