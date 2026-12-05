"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { CheckIcon, CloseIcon, PaletteIcon, TrashIcon, UploadIcon } from "@/components/icons";
import { IMAGE_ASSET_TYPES } from "@/lib/rich/tokens";
import { callRpc } from "@/lib/social/client";
import {
  CHAT_THEME_PATTERNS,
  CHAT_THEME_PRESETS,
  DEFAULT_THEME_BLUR,
  DEFAULT_THEME_OVERLAY,
  THEME_IMAGE_MAX_BYTES,
  chatBackdropImages,
  contrastTextForHex,
  saveLocalChatTheme,
  type ChatTheme,
  type ChatThemePattern,
} from "@/lib/social/chat-theme";
import { useUi } from "@/lib/store/ui";

const DEFAULT_CUSTOM: ChatTheme = {
  id: "custom",
  name: "Custom",
  bgFrom: "#1f1429",
  bgTo: "#09090b",
  myBubble: "#fc6a39",
  myText: "#ffffff",
  theirBubble: "#1f1d24",
  theirText: "#ffffff",
  accent: "#fc6a39",
  pattern: "glow",
};

export function ChatThemeSheet({
  onClose,
  currentTheme,
  partnerId,
  partnerUsername,
  onApply,
}: {
  onClose: () => void;
  currentTheme: ChatTheme | null;
  partnerId: string | null;
  partnerUsername: string | null;
  onApply: (theme: ChatTheme | null, scope: "thread" | "global") => void;
}) {
  const [draft, setDraft] = useState<ChatTheme | null>(currentTheme);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const showToast = useUi((s) => s.showToast);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const customBase = draft ?? DEFAULT_CUSTOM;

  function updateCustom(patch: Partial<ChatTheme>) {
    const nextMy = patch.myBubble ?? customBase.myBubble;
    const nextTheir = patch.theirBubble ?? customBase.theirBubble;
    const nextImage = patch.bgImage === undefined ? customBase.bgImage : patch.bgImage;
    setDraft({
      ...customBase,
      ...patch,
      id: "custom",
      name: nextImage ? "Custom photo" : "Custom",
      myText: contrastTextForHex(nextMy),
      theirText: contrastTextForHex(nextTheir),
      ...(nextImage
        ? {
            bgImage: nextImage,
            bgOverlay: patch.bgOverlay ?? customBase.bgOverlay ?? DEFAULT_THEME_OVERLAY,
            bgBlur: patch.bgBlur ?? customBase.bgBlur ?? DEFAULT_THEME_BLUR,
          }
        : {
            bgImage: undefined,
            bgOverlay: undefined,
            bgBlur: undefined,
          }),
    });
  }

  async function onPickWallpaper(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoErr(null);
    if (!IMAGE_ASSET_TYPES[file.type.toLowerCase()]) {
      return setPhotoErr("Use a JPG, PNG, WebP, or GIF image.");
    }
    if (file.size <= 0 || file.size > THEME_IMAGE_MAX_BYTES) {
      return setPhotoErr("Wallpaper photos must be 5 MB or smaller.");
    }
    setPhotoBusy(true);
    const form = new FormData();
    form.set("kind", "chat_theme");
    form.set("file", file);
    try {
      const res = await fetch("/api/assets", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { imageUrl?: string } | null;
      if (!res.ok || !data?.imageUrl) {
        setPhotoErr("Could not upload wallpaper photo.");
        setPhotoBusy(false);
        return;
      }
      updateCustom({
        bgImage: data.imageUrl,
        bgOverlay: customBase.bgOverlay ?? DEFAULT_THEME_OVERLAY,
        bgBlur: customBase.bgBlur ?? DEFAULT_THEME_BLUR,
      });
      setPhotoBusy(false);
    } catch {
      setPhotoErr("Upload failed. Try again.");
      setPhotoBusy(false);
    }
  }

  async function save(themeToSave: ChatTheme | null, scope: "thread" | "global") {
    if (busy) return;
    setBusy(true);
    saveLocalChatTheme(partnerUsername, themeToSave, scope);
    onApply(themeToSave, scope);
    const res = await callRpc("set_chat_theme", {
      p_partner: partnerId,
      p_theme: themeToSave,
      p_scope: scope,
    });
    setBusy(false);
    if (!res.ok) {
      showToast("Saved theme on this device");
    } else {
      showToast(
        !themeToSave
          ? "Chat theme reset to default"
          : scope === "global"
            ? `Applied "${themeToSave.name}" to all chats`
            : `Updated theme for @${partnerUsername ?? "chat"}`,
      );
    }
    onClose();
  }

  const previewStyle = draft ? chatBackdropImages(draft) : undefined;

  return (
    <div
      className="anim-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Chat theme"
    >
      <div
        className="anim-sheet flex max-h-[88dvh] w-full max-w-[440px] flex-col overflow-hidden rounded-t-3xl border border-divider bg-surface shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-divider px-4">
          <div className="flex items-center gap-2">
            <PaletteIcon className="h-4 w-4 text-[var(--brand)]" />
            <h2 className="text-[15px] font-semibold text-text">Chat theme</h2>
          </div>
          <button
            type="button"
            aria-label="Close theme picker"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-full text-text-2 hover:bg-hover hover:text-text"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </header>

        <div className="thin-scroll min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          {/* Live Preview */}
          <div
            style={previewStyle}
            className={`relative overflow-hidden rounded-2xl border border-divider p-3.5 ${
              draft ? "" : "bg-[var(--page)]"
            }`}
            data-theme-preview
          >
            {draft?.bgImage && (
              <>
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 scale-105 bg-cover bg-center"
                  style={{
                    backgroundImage: `url(${draft.bgImage})`,
                    filter: draft.bgBlur ? `blur(${draft.bgBlur}px)` : undefined,
                  }}
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0"
                  style={{ backgroundColor: `rgba(0, 0, 0, ${draft.bgOverlay ?? DEFAULT_THEME_OVERLAY})` }}
                />
              </>
            )}
            <div className="relative z-10 space-y-2 text-[13px]">
              <div className="flex justify-start">
                <span
                  style={
                    draft
                      ? { backgroundColor: draft.theirBubble, color: draft.theirText }
                      : undefined
                  }
                  className={`rounded-2xl px-3 py-1.5 shadow-sm ${
                    draft ? "" : "bg-hover text-text"
                  }`}
                >
                  Hey! Love this look
                </span>
              </div>
              <div className="flex justify-end">
                <span
                  style={
                    draft
                      ? { backgroundColor: draft.myBubble, color: draft.myText }
                      : undefined
                  }
                  className={`rounded-2xl px-3 py-1.5 shadow-sm ${
                    draft ? "" : "bg-[var(--brand-strong)] text-white"
                  }`}
                >
                  Set my own custom theme
                </span>
              </div>
            </div>
          </div>

          {/* Presets */}
          <div>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-text-2">
              Presets
            </p>
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className={`group relative flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-colors ${
                  draft === null
                    ? "border-[var(--brand)] bg-[var(--brand)]/10"
                    : "border-divider bg-hover/40 hover:bg-hover"
                }`}
              >
                <span className="grid h-9 w-full place-items-center rounded-lg border border-divider bg-[var(--page)]">
                  {draft === null && <CheckIcon className="h-4 w-4 text-[var(--brand)]" />}
                </span>
                <span className="w-full truncate text-[11px] font-medium text-text">Default</span>
              </button>

              {CHAT_THEME_PRESETS.map((preset) => {
                const active = draft?.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setDraft(preset)}
                    className={`group relative flex flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-colors ${
                      active
                        ? "border-[var(--brand)] bg-[var(--brand)]/10"
                        : "border-divider bg-hover/40 hover:bg-hover"
                    }`}
                  >
                    <span
                      style={{
                        backgroundImage: `linear-gradient(145deg, ${preset.bgFrom}, ${preset.bgTo})`,
                      }}
                      className="relative flex h-9 w-full items-center justify-center rounded-lg border border-white/10"
                    >
                      <span
                        style={{ backgroundColor: preset.myBubble }}
                        className="h-4 w-4 rounded-full ring-2 ring-white/80"
                      />
                      {active && (
                        <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-white text-black shadow">
                          <CheckIcon className="h-2.5 w-2.5" />
                        </span>
                      )}
                    </span>
                    <span className="w-full truncate text-[11px] font-medium text-text">
                      {preset.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom photo wallpaper */}
          <div className="space-y-3 rounded-2xl border border-divider bg-hover/35 p-3.5" data-theme-photo-section>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-semibold text-text">Custom photo wallpaper</p>
                <p className="text-[11.5px] text-text-2">Upload a background photo (up to 5 MB)</p>
              </div>
              {draft?.bgImage && (
                <button
                  type="button"
                  onClick={() => updateCustom({ bgImage: null })}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-divider px-2.5 text-[11.5px] font-medium text-error hover:bg-hover"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => void onPickWallpaper(e)}
              data-theme-photo-input
            />

            <div className="flex items-center gap-3">
              {draft?.bgImage && (
                // eslint-disable-next-line @next/next/no-img-element -- custom chat wallpaper thumbnail
                <img
                  src={draft.bgImage}
                  alt="Selected chat wallpaper"
                  className="h-12 w-12 shrink-0 rounded-xl border border-divider object-cover"
                />
              )}
              <button
                type="button"
                disabled={photoBusy}
                onClick={() => photoInputRef.current?.click()}
                data-theme-photo-upload
                className="btn-ghost min-h-[44px] flex-1 justify-center border-dashed"
              >
                <UploadIcon className="h-4 w-4" />
                {photoBusy ? "Uploading photo..." : draft?.bgImage ? "Change wallpaper photo" : "Upload photo"}
              </button>
            </div>

            {photoErr && (
              <p role="alert" className="text-[12px] text-error">
                {photoErr}
              </p>
            )}

            {draft?.bgImage && (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="flex items-center justify-between text-[12px] font-medium text-text-2">
                    <span>Dim photo</span>
                    <span className="tabular-nums text-text">{Math.round((draft.bgOverlay ?? DEFAULT_THEME_OVERLAY) * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={20}
                    max={85}
                    step={5}
                    value={Math.round((draft.bgOverlay ?? DEFAULT_THEME_OVERLAY) * 100)}
                    onChange={(e) => updateCustom({ bgOverlay: Number(e.target.value) / 100 })}
                    className="w-full accent-[var(--brand)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="flex items-center justify-between text-[12px] font-medium text-text-2">
                    <span>Blur</span>
                    <span className="tabular-nums text-text">{draft.bgBlur ?? DEFAULT_THEME_BLUR}px</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={16}
                    step={1}
                    value={draft.bgBlur ?? DEFAULT_THEME_BLUR}
                    onChange={(e) => updateCustom({ bgBlur: Number(e.target.value) })}
                    className="w-full accent-[var(--brand)]"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Custom photo wallpaper */}
          <div className="space-y-3 rounded-2xl border border-divider bg-hover/35 p-3.5" data-theme-photo-section>
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-semibold text-text">Custom photo wallpaper</p>
                <p className="text-[11.5px] text-text-2">Upload a background photo (up to 5 MB)</p>
              </div>
              {draft?.bgImage && (
                <button
                  type="button"
                  onClick={() => updateCustom({ bgImage: null })}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-divider px-2.5 text-[11.5px] font-medium text-error hover:bg-hover"
                >
                  <TrashIcon className="h-3.5 w-3.5" />
                  Remove
                </button>
              )}
            </div>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(e) => void onPickWallpaper(e)}
              data-theme-photo-input
            />

            <div className="flex items-center gap-3">
              {draft?.bgImage && (
                // eslint-disable-next-line @next/next/no-img-element -- custom chat wallpaper thumbnail
                <img
                  src={draft.bgImage}
                  alt="Selected chat wallpaper"
                  className="h-12 w-12 shrink-0 rounded-xl border border-divider object-cover"
                />
              )}
              <button
                type="button"
                disabled={photoBusy}
                onClick={() => photoInputRef.current?.click()}
                data-theme-photo-upload
                className="btn-ghost min-h-[44px] flex-1 justify-center border-dashed"
              >
                <UploadIcon className="h-4 w-4" />
                {photoBusy ? "Uploading photo..." : draft?.bgImage ? "Change wallpaper photo" : "Upload photo"}
              </button>
            </div>

            {photoErr && (
              <p role="alert" className="text-[12px] text-error">
                {photoErr}
              </p>
            )}

            {draft?.bgImage && (
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="flex items-center justify-between text-[12px] font-medium text-text-2">
                    <span>Dim photo</span>
                    <span className="tabular-nums text-text">{Math.round((draft.bgOverlay ?? DEFAULT_THEME_OVERLAY) * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min={20}
                    max={85}
                    step={5}
                    value={Math.round((draft.bgOverlay ?? DEFAULT_THEME_OVERLAY) * 100)}
                    onChange={(e) => updateCustom({ bgOverlay: Number(e.target.value) / 100 })}
                    className="w-full accent-[var(--brand)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="flex items-center justify-between text-[12px] font-medium text-text-2">
                    <span>Blur</span>
                    <span className="tabular-nums text-text">{draft.bgBlur ?? DEFAULT_THEME_BLUR}px</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={16}
                    step={1}
                    value={draft.bgBlur ?? DEFAULT_THEME_BLUR}
                    onChange={(e) => updateCustom({ bgBlur: Number(e.target.value) })}
                    className="w-full accent-[var(--brand)]"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Custom builder */}
          <div className="space-y-3 rounded-2xl border border-divider bg-hover/35 p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-text">Customize colors</p>
              <span className="font-mono text-[11px] text-text-3">
                {draft ? draft.myBubble : "default"}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                { label: "Top bg", key: "bgFrom" as const, val: customBase.bgFrom },
                { label: "Bottom bg", key: "bgTo" as const, val: customBase.bgTo },
                { label: "Your bubble", key: "myBubble" as const, val: customBase.myBubble },
                { label: "Their bubble", key: "theirBubble" as const, val: customBase.theirBubble },
                { label: "Accent", key: "accent" as const, val: customBase.accent },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-divider bg-surface px-2.5 py-2 hover:border-[var(--nav-active-border)]"
                >
                  <span className="text-[12px] font-medium text-text-2">{item.label}</span>
                  <input
                    type="color"
                    aria-label={item.label}
                    value={item.val}
                    onChange={(e) => updateCustom({ [item.key]: e.target.value })}
                    className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent p-0"
                  />
                </label>
              ))}
            </div>

            <div>
              <p className="mb-1.5 text-[12px] font-medium text-text-2">Backdrop style</p>
              <div className="grid grid-cols-4 gap-1.5">
                {CHAT_THEME_PATTERNS.map((p) => {
                  const selected = (draft?.pattern ?? "glow") === (p.id as ChatThemePattern);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => updateCustom({ pattern: p.id })}
                      className={`h-8 rounded-lg border text-[12px] font-medium transition-colors ${
                        selected && draft
                          ? "border-[var(--brand)] bg-[var(--brand)]/15 text-text"
                          : "border-divider bg-surface text-text-2 hover:bg-hover"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-divider px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={busy || (draft === null && currentTheme === null)}
            onClick={() => void save(null, partnerId ? "thread" : "global")}
            className="btn-ghost !h-9 !px-3 text-[12.5px]"
          >
            Reset
          </button>
          <div className="flex items-center gap-2">
            {partnerId && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void save(draft, "global")}
                className="btn-ghost !h-9 !px-3 text-[12.5px]"
              >
                All chats
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(draft, partnerId ? "thread" : "global")}
              className="btn-primary !h-9 !px-4 text-[13px]"
            >
              {busy ? "Saving" : partnerId ? "Apply theme" : "Apply to all chats"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
