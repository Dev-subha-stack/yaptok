// Direct messages as the pages show them: what dm_threads() and dm_thread()
// answer, read field by field.
// No imports besides the readers, so the tests load it directly.
import { readCreators, type Creator } from "../discover/types.ts";
import { sanitizeChatTheme, type ChatTheme } from "./chat-theme.ts";

export const MESSAGE_MAX = 1000;

export type MessageVideo = {
  id: string;
  caption: string;
  thumbnailUrl: string | null;
  mediaUrl?: string | null;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  verified: boolean;
};

export type MessageReply = {
  id: number;
  deleted: boolean;
  body: string;
  emojiMap?: Record<string, string>;
  gifUrl: string | null;
  hadVideo: boolean;
  senderUsername: string;
  mine: boolean;
};

export type MessageReaction = {
  emoji: string;
  imageUrl: string | null;
  count: number;
  mine: boolean;
};

export type Message = {
  id: number;
  body: string;
  gifUrl: string | null;
  emojiMap?: Record<string, string>;
  createdAt: string;
  editedAt?: string | null;
  mine: boolean;
  /** The clip sent along, or null. hadVideo says one was sent but is gone now. */
  video: MessageVideo | null;
  hadVideo: boolean;
  replyTo?: MessageReply | null;
  reactions?: MessageReaction[];
  /** Not saved yet: shown at once, confirmed when the server answers. */
  pending?: boolean;
};

export type Thread = { with: Creator; last: Message; unread: number };

const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

function readEmojiMap(v: unknown): Record<string, string> {
  const r = rec(v);
  if (!r) return {};
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(r)) {
    if (typeof val === "string" && val) out[k] = val;
  }
  return out;
}

function readReply(v: unknown): MessageReply | null {
  const r = rec(v);
  const id = Number(r?.id);
  if (!r || !Number.isInteger(id) || id <= 0) return null;
  const emojiMap = readEmojiMap(r.emoji_map);
  return {
    id,
    deleted: r.deleted === true,
    body: typeof r.body === "string" ? r.body : "",
    ...(Object.keys(emojiMap).length > 0 ? { emojiMap } : {}),
    gifUrl: typeof r.gif_url === "string" && r.gif_url ? r.gif_url : null,
    hadVideo: r.had_video === true,
    senderUsername: typeof r.sender_username === "string" ? r.sender_username : "",
    mine: r.mine === true,
  };
}

export function readReactions(v: unknown): MessageReaction[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((item) => {
    const r = rec(item);
    if (!r || typeof r.emoji !== "string" || !r.emoji) return [];
    const count = Math.max(0, Number(r.count) || 0);
    if (count === 0) return [];
    return [
      {
        emoji: r.emoji,
        imageUrl: typeof r.image_url === "string" && r.image_url ? r.image_url : null,
        count,
        mine: r.mine === true,
      },
    ];
  });
}

export function readMessage(value: unknown): Message | null {
  const r = rec(value);
  if (!r || typeof r.body !== "string") return null;
  const v = rec(r.video);
  const emojiMap = readEmojiMap(r.emoji_map);
  const username = v && typeof v.username === "string" ? v.username : "";
  const reactions = readReactions(r.reactions);
  const replyTo = readReply(r.reply_to);
  return {
    id: Number(r.id) || 0,
    body: r.body,
    gifUrl: typeof r.gif_url === "string" && r.gif_url ? r.gif_url : null,
    ...(Object.keys(emojiMap).length > 0 ? { emojiMap } : {}),
    createdAt: String(r.created_at ?? ""),
    editedAt: typeof r.edited_at === "string" && r.edited_at ? r.edited_at : null,
    mine: r.mine === true,
    video:
      v && typeof v.id === "string"
        ? {
            id: v.id,
            caption: typeof v.caption === "string" ? v.caption : "",
            thumbnailUrl: typeof v.thumbnail_url === "string" ? v.thumbnail_url : null,
            mediaUrl: typeof v.media_url === "string" && v.media_url ? v.media_url : null,
            username,
            displayName: typeof v.display_name === "string" && v.display_name ? v.display_name : username,
            avatarUrl: typeof v.avatar_url === "string" && v.avatar_url ? v.avatar_url : null,
            verified: v.verified === true,
          }
        : null,
    hadVideo: r.had_video === true,
    ...(replyTo ? { replyTo } : {}),
    ...(reactions.length > 0 ? { reactions } : {}),
  };
}

export function readMessages(value: unknown): Message[] {
  return Array.isArray(value) ? value.map(readMessage).filter((m): m is Message => m !== null) : [];
}

export function readThreads(value: unknown): Thread[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    const r = rec(row);
    const [person] = readCreators([r?.with]);
    const last = readMessage(r?.last);
    return r && person && last ? [{ with: person, last, unread: Math.max(0, Number(r.unread) || 0) }] : [];
  });
}

export function readThread(value: unknown): { with: Creator; messages: Message[]; theme: ChatTheme | null } | null {
  const r = rec(value);
  const [person] = readCreators([r?.with]);
  return r && person
    ? { with: person, messages: readMessages(r.messages), theme: sanitizeChatTheme(r.theme) }
    : null;
}

/** The one line under a name in the list of conversations. */
export function previewText(m: Pick<Message, "body" | "gifUrl" | "mine" | "video" | "hadVideo">): string {
  const what = m.body || (m.gifUrl ? "Sent a GIF" : m.video || m.hadVideo ? "Sent a clip" : "");
  return m.mine ? `You: ${what}` : what;
}

/**
 * Replaces server-confirmed messages with fresh poll results (reflecting edits,
 * reactions, and unsends) while keeping optimistic pending messages until confirmed.
 */
export function mergeMessages(have: Message[], fresh: Message[]): Message[] {
  const stillPending = have.filter(
    (m) =>
      m.pending &&
      !fresh.some((f) => f.mine && f.body === m.body && f.gifUrl === m.gifUrl && f.video?.id === m.video?.id),
  );
  return [...fresh, ...stillPending].sort((a, b) => (a.pending ? 1 : 0) - (b.pending ? 1 : 0) || a.id - b.id);
}
