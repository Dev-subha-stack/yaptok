"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { CloseIcon, GifIcon, PlusIcon, SearchIcon, SmileIcon } from "@/components/icons";
import {
  EMOJI_MAX_BYTES,
  IMAGE_ASSET_TYPES,
  normalizeShortcode,
  shortcodeProblem,
  type CustomEmojiItem,
} from "@/lib/rich/tokens";
import { useEmojis } from "@/lib/store/emojis";
import { useSession } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";

export type GifPick = {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
};

const QUICK_UNICODE = ["🔥", "😂", "❤️", "👏", "😭", "💀", "✨", "💯", "🙌", "🤩"];

export function EmojiGifPicker({
  signedIn,
  allowGif = true,
  gifMode = "attachment",
  placement = "top",
  align = "left",
  onSelectText,
  onSelectGif,
  disabled = false,
  compact = false,
  docked = false,
}: {
  signedIn: boolean;
  allowGif?: boolean;
  gifMode?: "attachment" | "token";
  placement?: "top" | "bottom";
  align?: "left" | "right";
  onSelectText: (snippet: string) => void;
  onSelectGif?: (gif: GifPick) => void;
  disabled?: boolean;
  compact?: boolean;
  docked?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"emoji" | "gif">("emoji");
  const [emojiSearch, setEmojiSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newFile, setNewFile] = useState<File | null>(null);
  const [newPreview, setNewPreview] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);

  const [gifQuery, setGifQuery] = useState("");
  const [gifs, setGifs] = useState<GifPick[]>([]);
  const [gifPage, setGifPage] = useState(1);
  const [gifHasNext, setGifHasNext] = useState(false);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifErr, setGifErr] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const showToast = useUi((s) => s.showToast);
  const userId = useSession((s) => s.user?.id ?? null);

  const items = useEmojis((s) => s.items);
  const loaded = useEmojis((s) => s.loaded);
  const loadEmojis = useEmojis((s) => s.load);
  const addEmoji = useEmojis((s) => s.addEmoji);

  useEffect(() => {
    if (!open) return;
    if (signedIn) {
      void loadEmojis(userId);
    }
  }, [open, signedIn, userId, loadEmojis]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (newPreview) URL.revokeObjectURL(newPreview);
    };
  }, [newPreview]);

  async function fetchGifs(q: string, page: number, append: boolean) {
    setGifLoading(true);
    setGifErr(null);
    try {
      const params = new URLSearchParams({ q: q.trim(), page: String(page), limit: "18" });
      const res = await fetch(`/api/gifs?${params.toString()}`);
      const data = (await res.json().catch(() => null)) as {
        gifs?: GifPick[];
        page?: number;
        hasNext?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !data || !Array.isArray(data.gifs)) {
        setGifErr("Could not load GIFs right now.");
        setGifLoading(false);
        return;
      }
      setGifs((prev) => (append ? [...prev, ...data.gifs!] : data.gifs!));
      setGifPage(data.page ?? page);
      setGifHasNext(Boolean(data.hasNext));
    } catch {
      setGifErr("Could not load GIFs right now.");
    } finally {
      setGifLoading(false);
    }
  }

  useEffect(() => {
    if (!open || tab !== "gif") return;
    const t = setTimeout(() => {
      void fetchGifs(gifQuery, 1, false);
    }, gifQuery.trim() ? 280 : 0);
    return () => clearTimeout(t);
  }, [open, tab, gifQuery]);

  const filtered = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (e) =>
        e.shortcode.includes(q) ||
        e.creatorUsername.toLowerCase().includes(q) ||
        e.creatorDisplayName.toLowerCase().includes(q),
    );
  }, [items, emojiSearch]);

  const mine = useMemo(() => filtered.filter((e) => e.mine), [filtered]);
  const followedGroups = useMemo(() => {
    const groups = new Map<string, { username: string; displayName: string; list: CustomEmojiItem[] }>();
    for (const e of filtered) {
      if (e.mine) continue;
      const g = groups.get(e.creatorId) ?? {
        username: e.creatorUsername,
        displayName: e.creatorDisplayName,
        list: [],
      };
      g.list.push(e);
      groups.set(e.creatorId, g);
    }
    return [...groups.values()];
  }, [filtered]);

  function onFilePicked(e: ChangeEvent<HTMLInputElement>) {
    setCreateErr(null);
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!IMAGE_ASSET_TYPES[f.type.toLowerCase()]) {
      setCreateErr("Use PNG, JPG, WebP, or GIF.");
      return;
    }
    if (f.size > EMOJI_MAX_BYTES) {
      setCreateErr("Keep custom emojis under 512 KB.");
      return;
    }
    if (newPreview) URL.revokeObjectURL(newPreview);
    setNewFile(f);
    setNewPreview(URL.createObjectURL(f));
    if (!newCode.trim()) {
      const guessed = normalizeShortcode(f.name.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_]+/g, "_")).slice(0, 24);
      if (guessed.length >= 2) setNewCode(guessed);
    }
  }

  async function uploadEmoji() {
    if (!newFile || createBusy) return;
    const clean = normalizeShortcode(newCode);
    const prob = shortcodeProblem(clean);
    if (prob) {
      setCreateErr(prob);
      return;
    }
    setCreateBusy(true);
    setCreateErr(null);
    const form = new FormData();
    form.set("kind", "emoji");
    form.set("shortcode", clean);
    form.set("file", newFile);

    try {
      const res = await fetch("/api/assets", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { emoji?: CustomEmojiItem; message?: string; error?: string } | null;
      if (!res.ok || !data?.emoji) {
        setCreateErr(data?.message ?? "Could not save emoji.");
        setCreateBusy(false);
        return;
      }
      addEmoji(data.emoji);
      onSelectText(`:${data.emoji.shortcode}:`);
      showToast(`Added :${data.emoji.shortcode}:`);
      setNewCode("");
      setNewFile(null);
      if (newPreview) {
        URL.revokeObjectURL(newPreview);
        setNewPreview(null);
      }
      setCreating(false);
      setCreateBusy(false);
    } catch {
      setCreateErr("Upload failed. Try again.");
      setCreateBusy(false);
    }
  }

  function handlePickGif(gif: GifPick) {
    if (gifMode === "attachment" && onSelectGif) {
      onSelectGif(gif);
    } else {
      onSelectText(`[gif:${gif.url}]`);
    }
    setOpen(false);
  }

  const posClass = placement === "top" ? "bottom-12" : "top-12";
  const alignClass = align === "right" ? "right-0" : "left-0";
  const triggerSize = compact ? "h-8 w-8" : "h-11 w-11";
  const iconSize = compact ? "h-[18px] w-[18px]" : "h-5 w-5";

  return (
    <div
      ref={rootRef}
      className={`${docked ? "static" : "relative"} inline-flex shrink-0 items-center ${compact ? "gap-0.5" : "gap-1"}`}
      data-no-swipe
    >
      <button
        type="button"
        disabled={disabled}
        aria-label="Add emoji or GIF"
        aria-expanded={open}
        data-emoji-trigger
        onClick={() => {
          setTab("emoji");
          setOpen((v) => (v && tab === "emoji" ? false : true));
        }}
        className={`grid ${triggerSize} place-items-center rounded-full text-text-2 transition-colors hover:bg-hover hover:text-text disabled:opacity-40 ${
          open && tab === "emoji" ? "bg-hover text-[var(--brand)]" : ""
        }`}
      >
        <SmileIcon className={iconSize} />
      </button>

      {allowGif && (
        <button
          type="button"
          disabled={disabled}
          aria-label="Add GIF"
          aria-expanded={open && tab === "gif"}
          data-gif-trigger
          onClick={() => {
            setTab("gif");
            setOpen((v) => (v && tab === "gif" ? false : true));
          }}
          className={`grid ${triggerSize} place-items-center rounded-full text-text-2 transition-colors hover:bg-hover hover:text-text disabled:opacity-40 ${
            open && tab === "gif" ? "bg-hover text-[var(--brand)]" : ""
          }`}
        >
          <GifIcon className={iconSize} />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Emoji and GIF picker"
          style={{ boxShadow: "var(--menu-shadow)" }}
          className={
            docked
              ? "anim-menu absolute inset-x-2.5 bottom-full z-50 mb-2 flex max-h-[min(340px,52dvh)] flex-col overflow-hidden rounded-2xl border border-divider bg-surface"
              : `anim-menu absolute z-50 flex max-h-[min(360px,55dvh)] w-[min(320px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-divider bg-surface ${posClass} ${alignClass}`
          }
        >
          <div className="flex shrink-0 items-center justify-between border-b border-divider px-2.5 py-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTab("emoji")}
                className={`h-8 rounded-full px-3 text-[13px] font-medium transition-colors ${
                  tab === "emoji" ? "bg-[var(--brand)] text-white" : "text-text-2 hover:bg-hover hover:text-text"
                }`}
              >
                Emojis
              </button>
              {allowGif && (
                <button
                  type="button"
                  onClick={() => setTab("gif")}
                  className={`h-8 rounded-full px-3 text-[13px] font-medium transition-colors ${
                    tab === "gif" ? "bg-[var(--brand)] text-white" : "text-text-2 hover:bg-hover hover:text-text"
                  }`}
                >
                  GIFs
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label="Close picker"
              onClick={() => setOpen(false)}
              className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-hover hover:text-text"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>

          {tab === "emoji" ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 space-y-3">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3" />
                  <input
                    aria-label="Filter emojis"
                    placeholder="Filter custom emojis"
                    value={emojiSearch}
                    onChange={(e) => setEmojiSearch(e.target.value)}
                    className="field !h-9 !rounded-full !pl-9 text-[13px]"
                  />
                </div>
                {signedIn && (
                  <button
                    type="button"
                    onClick={() => {
                      setCreating((v) => !v);
                      setCreateErr(null);
                    }}
                    className="flex h-9 shrink-0 items-center gap-1 rounded-full border border-divider px-3 text-[12px] font-medium text-text hover:bg-hover"
                  >
                    <PlusIcon className="h-3.5 w-3.5" />
                    Create
                  </button>
                )}
              </div>

              {creating && signedIn && (
                <div className="space-y-2.5 rounded-xl border border-divider bg-hover p-2.5">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-dashed border-divider bg-surface text-text-2 hover:border-[var(--brand)]"
                      title="Choose image or GIF"
                    >
                      {newPreview ? (
                        // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                        <img src={newPreview} alt="" className="h-9 w-9 object-contain" />
                      ) : (
                        <PlusIcon className="h-4 w-4" />
                      )}
                    </button>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={onFilePicked}
                    />
                    <div className="min-w-0 flex-1">
                      <input
                        aria-label="Emoji shortcode"
                        placeholder="shortcode (e.g. hype)"
                        value={newCode}
                        maxLength={24}
                        autoCapitalize="none"
                        spellCheck={false}
                        onChange={(e) => setNewCode(e.target.value)}
                        className="field !h-9 text-[13px]"
                      />
                    </div>
                  </div>
                  {createErr && <p className="text-[12px] text-error">{createErr}</p>}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-text-2">PNG, JPG, WebP or GIF up to 512 KB</span>
                    <button
                      type="button"
                      disabled={!newFile || !newCode.trim() || createBusy}
                      onClick={() => void uploadEmoji()}
                      className="btn-primary !h-8 !px-3 text-[12px]"
                    >
                      {createBusy ? "Saving" : "Upload"}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-text-3">Quick reactions</p>
                <div className="grid grid-cols-5 gap-1">
                  {QUICK_UNICODE.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        onSelectText(u);
                        setOpen(false);
                      }}
                      className="grid h-11 place-items-center rounded-xl text-[20px] transition-transform hover:scale-110 hover:bg-hover"
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>

              {!signedIn ? (
                <p className="rounded-xl bg-hover p-3 text-center text-[13px] text-text-2">
                  <Link href="/login" className="font-medium text-[var(--link)] hover:underline">
                    Sign in
                  </Link>{" "}
                  to upload custom emojis and unlock emojis from creators you follow.
                </p>
              ) : (
                <>
                  {mine.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-text-3">Your emojis</p>
                      <div className="grid grid-cols-6 gap-1">
                        {mine.map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            title={`:${e.shortcode}:`}
                            aria-label={`:${e.shortcode}:`}
                            onClick={() => {
                              onSelectText(`:${e.shortcode}:`);
                              setOpen(false);
                            }}
                            className="grid h-11 place-items-center rounded-xl transition-transform hover:scale-110 hover:bg-hover"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- custom emoji asset */}
                            <img src={e.imageUrl} alt={`:${e.shortcode}:`} className="h-7 w-7 object-contain" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {followedGroups.map((group) => (
                    <div key={group.username}>
                      <p className="mb-1.5 truncate text-[11px] font-medium text-text-2">
                        {group.displayName} <span className="text-text-3">@{group.username}</span>
                      </p>
                      <div className="grid grid-cols-6 gap-1">
                        {group.list.map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            title={`:${e.shortcode}:`}
                            aria-label={`:${e.shortcode}:`}
                            onClick={() => {
                              onSelectText(`:${e.shortcode}:`);
                              setOpen(false);
                            }}
                            className="grid h-11 place-items-center rounded-xl transition-transform hover:scale-110 hover:bg-hover"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element -- custom emoji asset */}
                            <img src={e.imageUrl} alt={`:${e.shortcode}:`} className="h-7 w-7 object-contain" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}

                  {loaded && mine.length === 0 && followedGroups.length === 0 && (
                    <p className="py-2 text-center text-[13px] text-text-2">
                      No custom emojis yet. Create one above or follow creators to unlock theirs.
                    </p>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="min-h-0 flex-1 flex flex-col overflow-hidden p-3">
              <div className="relative mb-2.5 shrink-0">
                <SearchIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-3" />
                <input
                  aria-label="Search GIFs"
                  placeholder="Search GIFs on GifSnap"
                  value={gifQuery}
                  onChange={(e) => setGifQuery(e.target.value)}
                  className="field !h-9 !rounded-full !pl-9 text-[13px]"
                />
              </div>

              <div className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5">
                {gifErr && <p className="py-6 text-center text-[13px] text-error">{gifErr}</p>}
                {!gifErr && gifs.length === 0 && !gifLoading && (
                  <p className="py-8 text-center text-[13px] text-text-2">No GIFs matched.</p>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {gifs.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handlePickGif(g)}
                      className="group relative aspect-[4/3] overflow-hidden rounded-xl border border-divider bg-hover text-left transition-transform hover:scale-[1.02] active:scale-[0.98]"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- GifSnap animated preview */}
                      <img src={g.previewUrl} alt={g.title} loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
                {gifLoading && <p className="py-3 text-center text-[12px] text-text-2">Loading GIFs</p>}
                {gifHasNext && !gifLoading && (
                  <button
                    type="button"
                    onClick={() => void fetchGifs(gifQuery, gifPage + 1, true)}
                    className="btn-ghost mt-2.5 w-full !h-9 text-[13px]"
                  >
                    Load more GIFs
                  </button>
                )}
              </div>
              <p className="mt-1.5 shrink-0 text-right text-[10px] text-text-3">Powered by GifSnap</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
