export const EMOJI_SHORTCODE_RE = /^[a-z0-9_]{2,24}$/;
export const EMOJI_TOKEN_RE = /:([A-Za-z0-9_]{2,24}):/g;
export const GIF_TOKEN_RE = /\[gif:(https?:\/\/[^\s\]]+|\/api\/assets\/[^\s\]]+)\]/g;

export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const EMOJI_MAX_BYTES = 512 * 1024;

export const IMAGE_ASSET_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

export type CustomEmojiItem = {
  id: string;
  shortcode: string;
  imageUrl: string;
  creatorId: string;
  creatorUsername: string;
  creatorDisplayName: string;
  mine: boolean;
};

export type EmojiDictionary = Record<string, string>;

export type RichSegment =
  | { kind: "text"; text: string }
  | { kind: "emoji"; shortcode: string; imageUrl: string }
  | { kind: "gif"; url: string }
  | { kind: "hashtag"; tag: string };

export function normalizeShortcode(raw: string): string {
  return raw.trim().toLowerCase().replace(/^:+|:+$/g, "");
}

export function shortcodeProblem(raw: string): string | null {
  const clean = normalizeShortcode(raw);
  if (clean.length < 2) return "Use at least 2 characters (letters, numbers, or _).";
  if (clean.length > 24) return "Use at most 24 characters.";
  if (!EMOJI_SHORTCODE_RE.test(clean)) return "Only lowercase letters, numbers, and underscores are allowed.";
  return null;
}

export function isAllowedGifUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (trimmed.startsWith("/api/assets/")) return true;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return host === "gifsnap.com" || host.endsWith(".gifsnap.com");
  } catch {
    return false;
  }
}

export function extractShortcodes(text: string): string[] {
  const found = new Set<string>();
  const re = new RegExp(EMOJI_TOKEN_RE.source, "g");
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    found.add(match[1].toLowerCase());
  }
  return [...found];
}

export function extractShortcodesMany(texts: (string | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const t of texts) {
    if (!t) continue;
    for (const code of extractShortcodes(t)) found.add(code);
  }
  return [...found];
}

const COMBINED_RE = /\[gif:(https?:\/\/[^\s\]]+|\/api\/assets\/[^\s\]]+)\]|(:[A-Za-z0-9_]{2,24}:)|(#([A-Za-z0-9_]{1,30}))/g;

/**
 * Splits plain text into safe React-renderable segments for inline custom
 * emojis, inline GifSnap GIF embeds, and optional #hashtags.
 */
export function parseRichSegments(
  text: string,
  emojiMap: EmojiDictionary = {},
  options: { linkHashtags?: boolean } = {},
): RichSegment[] {
  if (!text) return [];
  const out: RichSegment[] = [];
  const re = new RegExp(COMBINED_RE.source, "g");
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = re.exec(text)) !== null) {
    if (match.index > lastIndex) {
      out.push({ kind: "text", text: text.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (match[1]) {
      const candidate = match[1];
      if (isAllowedGifUrl(candidate)) {
        out.push({ kind: "gif", url: candidate });
      } else {
        out.push({ kind: "text", text: raw });
      }
    } else if (match[2]) {
      const code = match[2].slice(1, -1).toLowerCase();
      const url = emojiMap[code];
      if (url) {
        out.push({ kind: "emoji", shortcode: code, imageUrl: url });
      } else {
        out.push({ kind: "text", text: raw });
      }
    } else if (match[4]) {
      const prevChar = match.index > 0 ? text[match.index - 1] : "";
      if (options.linkHashtags && (!prevChar || !/[A-Za-z0-9_]/.test(prevChar))) {
        out.push({ kind: "hashtag", tag: match[4].toLowerCase() });
      } else {
        out.push({ kind: "text", text: raw });
      }
    }
    lastIndex = re.lastIndex;
  }

  if (lastIndex < text.length) {
    out.push({ kind: "text", text: text.slice(lastIndex) });
  }
  return out;
}

export function isEmojiOnlyText(text: string, emojiMap: EmojiDictionary): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  const segs = parseRichSegments(trimmed, emojiMap);
  let emojiCount = 0;
  for (const s of segs) {
    if (s.kind === "emoji") {
      emojiCount += 1;
    } else if (s.kind === "text") {
      if (s.text.trim().length > 0) return false;
    } else {
      return false;
    }
  }
  return emojiCount > 0 && emojiCount <= 6;
}
