export type ChatThemePattern = "none" | "dots" | "glow" | "grid";

export const THEME_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const DEFAULT_THEME_OVERLAY = 0.48;
export const DEFAULT_THEME_BLUR = 0;

export type ChatTheme = {
  id: string;
  name: string;
  bgFrom: string;
  bgTo: string;
  myBubble: string;
  myText: string;
  theirBubble: string;
  theirText: string;
  accent: string;
  pattern: ChatThemePattern;
  bgImage?: string | null;
  bgOverlay?: number;
  bgBlur?: number;
};

export const CHAT_THEME_PATTERNS: { id: ChatThemePattern; label: string }[] = [
  { id: "none", label: "Clean" },
  { id: "glow", label: "Glow" },
  { id: "dots", label: "Dots" },
  { id: "grid", label: "Grid" },
];

export const CHAT_THEME_PRESETS: ChatTheme[] = [
  {
    id: "crimson",
    name: "Crimson",
    bgFrom: "#2c0b10",
    bgTo: "#0b0608",
    myBubble: "#b91c1c",
    myText: "#ffffff",
    theirBubble: "#261317",
    theirText: "#ffffff",
    accent: "#ef4444",
    pattern: "glow",
  },
  {
    id: "midnight",
    name: "Midnight",
    bgFrom: "#0b1733",
    bgTo: "#060913",
    myBubble: "#2563eb",
    myText: "#ffffff",
    theirBubble: "#172036",
    theirText: "#ffffff",
    accent: "#60a5fa",
    pattern: "dots",
  },
  {
    id: "sunset",
    name: "Sunset",
    bgFrom: "#2e1209",
    bgTo: "#0d0706",
    myBubble: "#ea580c",
    myText: "#ffffff",
    theirBubble: "#261611",
    theirText: "#ffffff",
    accent: "#fc6a39",
    pattern: "glow",
  },
  {
    id: "emerald",
    name: "Forest",
    bgFrom: "#07261a",
    bgTo: "#050b08",
    myBubble: "#059669",
    myText: "#ffffff",
    theirBubble: "#12241c",
    theirText: "#ffffff",
    accent: "#34d399",
    pattern: "dots",
  },
  {
    id: "violet",
    name: "Neon Berry",
    bgFrom: "#240b36",
    bgTo: "#090611",
    myBubble: "#9333ea",
    myText: "#ffffff",
    theirBubble: "#21132e",
    theirText: "#ffffff",
    accent: "#c084fc",
    pattern: "grid",
  },
  {
    id: "rose",
    name: "Rose Quartz",
    bgFrom: "#2e0f22",
    bgTo: "#0d070b",
    myBubble: "#db2777",
    myText: "#ffffff",
    theirBubble: "#281421",
    theirText: "#ffffff",
    accent: "#f472b6",
    pattern: "glow",
  },
  {
    id: "gold",
    name: "Obsidian Gold",
    bgFrom: "#241b08",
    bgTo: "#090806",
    myBubble: "#d97706",
    myText: "#ffffff",
    theirBubble: "#211b10",
    theirText: "#ffffff",
    accent: "#fbbf24",
    pattern: "grid",
  },
];

const HEX_RE = /^#[0-9a-f]{6}$/i;
const PATTERNS = new Set<ChatThemePattern>(["none", "dots", "glow", "grid"]);

export function isHexColor(v: unknown): v is string {
  return typeof v === "string" && HEX_RE.test(v.trim());
}

function cleanHex(v: unknown, fallback: string): string {
  return isHexColor(v) ? v.trim().toLowerCase() : fallback;
}

/** Computes crisp white or dark ink text color for any #rrggbb background. */
export function contrastTextForHex(hex: string): "#ffffff" | "#111111" {
  const clean = cleanHex(hex, "#111111").slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.42 ? "#111111" : "#ffffff";
}

const SAFE_THEME_IMAGE_RE = /^\/api\/assets\/themes\/[a-zA-Z0-9-]{8,64}\/[a-zA-Z0-9._-]{4,100}$/;

export function isSafeThemeImageUrl(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const trimmed = v.trim();
  if (trimmed.length === 0 || trimmed.length > 300 || trimmed.includes("..")) return false;
  return SAFE_THEME_IMAGE_RE.test(trimmed);
}

export function clampThemeOverlay(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_THEME_OVERLAY;
  return Math.round(Math.min(0.85, Math.max(0.2, n)) * 100) / 100;
}

export function clampThemeBlur(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return DEFAULT_THEME_BLUR;
  return Math.round(Math.min(16, Math.max(0, n)));
}

export function sanitizeChatTheme(raw: unknown): ChatTheme | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim().slice(0, 32) : "custom";
  if (!id || id === "default") return null;

  const preset = CHAT_THEME_PRESETS.find((p) => p.id === id);
  const base = preset ?? CHAT_THEME_PRESETS[0];

  const bgFrom = cleanHex(r.bgFrom, base.bgFrom);
  const bgTo = cleanHex(r.bgTo, base.bgTo);
  const myBubble = cleanHex(r.myBubble, base.myBubble);
  const theirBubble = cleanHex(r.theirBubble, base.theirBubble);
  const accent = cleanHex(r.accent, base.accent);
  const pattern: ChatThemePattern = PATTERNS.has(r.pattern as ChatThemePattern)
    ? (r.pattern as ChatThemePattern)
    : base.pattern;
  const bgImage = isSafeThemeImageUrl(r.bgImage) ? r.bgImage.trim() : null;

  return {
    id,
    name: typeof r.name === "string" && r.name.trim() ? r.name.trim().slice(0, 32) : base.name,
    bgFrom,
    bgTo,
    myBubble,
    myText: contrastTextForHex(myBubble),
    theirBubble,
    theirText: contrastTextForHex(theirBubble),
    accent,
    pattern,
    ...(bgImage
      ? {
          bgImage,
          bgOverlay: clampThemeOverlay(r.bgOverlay),
          bgBlur: clampThemeBlur(r.bgBlur),
        }
      : {}),
  };
}

export function chatBackdropImages(theme: ChatTheme): { backgroundImage: string; backgroundSize?: string } {
  const baseGrad = `linear-gradient(165deg, ${theme.bgFrom} 0%, ${theme.bgTo} 100%)`;
  if (theme.pattern === "glow") {
    return {
      backgroundImage: `radial-gradient(circle at 82% 14%, ${theme.accent}33 0%, transparent 45%), radial-gradient(circle at 16% 84%, ${theme.myBubble}2b 0%, transparent 48%), ${baseGrad}`,
    };
  }
  if (theme.pattern === "dots") {
    return {
      backgroundImage: `radial-gradient(${theme.accent}24 1.25px, transparent 1.25px), ${baseGrad}`,
      backgroundSize: "22px 22px, 100% 100%",
    };
  }
  if (theme.pattern === "grid") {
    return {
      backgroundImage: `linear-gradient(to right, ${theme.accent}18 1px, transparent 1px), linear-gradient(to bottom, ${theme.accent}18 1px, transparent 1px), ${baseGrad}`,
      backgroundSize: "28px 28px, 28px 28px, 100% 100%",
    };
  }
  return { backgroundImage: baseGrad };
}

const THREAD_PREFIX = "yaptok-chat-theme:";
const GLOBAL_THEME_KEY = "yaptok-chat-theme-global";

export function readLocalChatTheme(partnerUsername: string): ChatTheme | null {
  if (typeof window === "undefined") return null;
  try {
    const rawThread = localStorage.getItem(`${THREAD_PREFIX}${partnerUsername.toLowerCase()}`);
    if (rawThread) {
      if (rawThread === "default") return null;
      return sanitizeChatTheme(JSON.parse(rawThread));
    }
    const rawGlobal = localStorage.getItem(GLOBAL_THEME_KEY);
    if (rawGlobal && rawGlobal !== "default") {
      return sanitizeChatTheme(JSON.parse(rawGlobal));
    }
  } catch {
    // Storage blocked or malformed.
  }
  return null;
}

export function saveLocalChatTheme(
  partnerUsername: string | null,
  theme: ChatTheme | null,
  scope: "thread" | "global" = "thread",
): void {
  if (typeof window === "undefined") return;
  try {
    const payload = theme ? JSON.stringify(theme) : "default";
    if (scope === "global" || !partnerUsername) {
      localStorage.setItem(GLOBAL_THEME_KEY, payload);
      if (partnerUsername) localStorage.removeItem(`${THREAD_PREFIX}${partnerUsername.toLowerCase()}`);
    } else {
      localStorage.setItem(`${THREAD_PREFIX}${partnerUsername.toLowerCase()}`, payload);
    }
  } catch {
    // Storage blocked.
  }
}
