"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import {
  BIO_MAX,
  DISPLAY_NAME_MAX,
  accountErrorText,
  normalizeUsername,
} from "@/lib/accounts/validation";
import {
  AVATAR_MAX_BYTES,
  EMOJI_MAX_BYTES,
  IMAGE_ASSET_TYPES,
  normalizeShortcode,
  shortcodeProblem,
  type CustomEmojiItem,
} from "@/lib/rich/tokens";
import { callRpc } from "@/lib/social/client";
import { playNotificationSound } from "@/lib/sound";
import { useEmojis } from "@/lib/store/emojis";
import { useSession } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";
import { Avatar } from "../Avatar";
import { FormError, TextField } from "../auth/fields";
import { useUsernameCheck, usernameNote } from "../auth/useUsernameCheck";
import { PlusIcon, TrashIcon } from "../icons";
import { EmojiGifPicker } from "../rich/EmojiGifPicker";
import { AvatarAdjustModal } from "./AvatarAdjustModal";
import { DeleteAccount } from "./DeleteAccount";

export type SettingsProfile = {
  id: string;
  email: string | null;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
};

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="border-b border-divider py-6 last:border-0 md:grid md:grid-cols-[220px_1fr] md:gap-8">
      <div className="mb-4 md:mb-0">
        <h2 className="text-[16px] font-medium leading-[22px] text-text">{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-[18px] text-text-2">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function SettingsForm({ profile, disabled }: { profile: SettingsProfile; disabled?: boolean }) {
  const router = useRouter();
  const showToast = useUi((s) => s.showToast);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.avatarUrl);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarErr, setAvatarErr] = useState<string | null>(null);
  const [avatarDraft, setAvatarDraft] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [emojiCode, setEmojiCode] = useState("");
  const [emojiFile, setEmojiFile] = useState<File | null>(null);
  const [emojiPreview, setEmojiPreview] = useState<string | null>(null);
  const [emojiBusy, setEmojiBusy] = useState(false);
  const [emojiErr, setEmojiErr] = useState<string | null>(null);

  const avatarInput = useRef<HTMLInputElement>(null);
  const emojiInput = useRef<HTMLInputElement>(null);
  const bioRef = useRef<HTMLTextAreaElement>(null);

  const emojiItems = useEmojis((s) => s.items);
  const loadEmojis = useEmojis((s) => s.load);
  const addEmoji = useEmojis((s) => s.addEmoji);
  const removeEmoji = useEmojis((s) => s.removeEmoji);

  const notifySounds = useUi((s) => s.notifySounds);
  const setNotifySounds = useUi((s) => s.setNotifySounds);
  const syncNotifySounds = useUi((s) => s.syncNotifySounds);

  const myEmojis = emojiItems.filter((e) => e.mine);

  useEffect(() => {
    syncNotifySounds();
  }, [syncNotifySounds]);

  useEffect(() => {
    if (!disabled) void loadEmojis(profile.id);
  }, [disabled, profile.id, loadEmojis]);

  useEffect(() => {
    return () => {
      if (emojiPreview) URL.revokeObjectURL(emojiPreview);
    };
  }, [emojiPreview]);

  const status = useUsernameCheck(username, profile.username);
  const note = usernameNote(status);

  const dirty =
    displayName !== profile.displayName ||
    normalizeUsername(username) !== profile.username ||
    bio !== profile.bio;

  function syncSessionProfile(next: Partial<{ avatarUrl: string | null; displayName: string; username: string }>) {
    const sess = useSession.getState();
    if (!sess.user || sess.user.id !== profile.id) return;
    sess.setUser({ ...sess.user, ...next }, sess.admin);
  }

  async function uploadAvatarFile(file: File) {
    setAvatarErr(null);
    if (!IMAGE_ASSET_TYPES[file.type.toLowerCase()]) {
      setAvatarDraft(null);
      return setAvatarErr("Use a PNG, JPG, WebP, or GIF image.");
    }
    if (file.size > AVATAR_MAX_BYTES) {
      setAvatarDraft(null);
      return setAvatarErr("Profile pictures must be 5 MB or smaller.");
    }
    setAvatarBusy(true);
    const form = new FormData();
    form.set("kind", "avatar");
    form.set("file", file);
    try {
      const res = await fetch("/api/assets", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { avatarUrl?: string; error?: string } | null;
      if (!res.ok || !data?.avatarUrl) {
        setAvatarErr("Could not upload your picture.");
        setAvatarBusy(false);
        return;
      }
      setAvatarDraft(null);
      setAvatarUrl(data.avatarUrl);
      syncSessionProfile({ avatarUrl: data.avatarUrl });
      showToast("Profile picture updated");
      setAvatarBusy(false);
      router.refresh();
    } catch {
      setAvatarErr("Upload failed. Try again.");
      setAvatarBusy(false);
    }
  }

  function onAvatarPick(e: ChangeEvent<HTMLInputElement>) {
    setAvatarErr(null);
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!IMAGE_ASSET_TYPES[file.type.toLowerCase()]) {
      return setAvatarErr("Use a PNG, JPG, WebP, or GIF image.");
    }
    if (file.size > 20 * 1024 * 1024) {
      return setAvatarErr("Choose an image 20 MB or smaller.");
    }
    setAvatarDraft(file);
  }

  async function openAdjustCurrentAvatar() {
    if (!avatarUrl || avatarBusy) return;
    setAvatarErr(null);
    setAvatarBusy(true);
    try {
      const res = await fetch(avatarUrl);
      if (!res.ok) throw new Error("fetch_failed");
      const blob = await res.blob();
      if (!IMAGE_ASSET_TYPES[blob.type.toLowerCase()]) {
        setAvatarErr("Upload a new picture to adjust it.");
        setAvatarBusy(false);
        return;
      }
      const ext = IMAGE_ASSET_TYPES[blob.type.toLowerCase()] ?? "webp";
      setAvatarDraft(new File([blob], `current-avatar.${ext}`, { type: blob.type }));
      setAvatarBusy(false);
    } catch {
      setAvatarErr("Could not load this external picture for editing. Upload an image directly to adjust it.");
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    if (avatarBusy || !avatarUrl) return;
    setAvatarBusy(true);
    setAvatarErr(null);
    try {
      const res = await fetch("/api/assets", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "avatar" }),
      });
      if (!res.ok) {
        setAvatarErr("Could not remove your picture.");
        setAvatarBusy(false);
        return;
      }
      setAvatarUrl(null);
      syncSessionProfile({ avatarUrl: null });
      showToast("Profile picture removed");
      setAvatarBusy(false);
      router.refresh();
    } catch {
      setAvatarErr("Could not remove your picture.");
      setAvatarBusy(false);
    }
  }

  function insertIntoBio(snippet: string) {
    const el = bioRef.current;
    const start = el?.selectionStart ?? bio.length;
    const end = el?.selectionEnd ?? bio.length;
    const prefix = start > 0 && !/\s$/.test(bio.slice(0, start)) ? " " : "";
    const next = (bio.slice(0, start) + prefix + snippet + bio.slice(end)).slice(0, BIO_MAX);
    setBio(next);
  }

  function onEmojiFilePick(e: ChangeEvent<HTMLInputElement>) {
    setEmojiErr(null);
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!IMAGE_ASSET_TYPES[f.type.toLowerCase()]) {
      return setEmojiErr("Use PNG, JPG, WebP, or GIF.");
    }
    if (f.size > EMOJI_MAX_BYTES) {
      return setEmojiErr("Custom emojis must be 512 KB or smaller.");
    }
    if (emojiPreview) URL.revokeObjectURL(emojiPreview);
    setEmojiFile(f);
    setEmojiPreview(URL.createObjectURL(f));
    if (!emojiCode.trim()) {
      const clean = normalizeShortcode(f.name.replace(/\.[^.]+$/, "").replace(/[^a-z0-9_]+/g, "_")).slice(0, 24);
      if (clean.length >= 2) setEmojiCode(clean);
    }
  }

  async function createEmoji(e: FormEvent) {
    e.preventDefault();
    if (!emojiFile || emojiBusy) return;
    const clean = normalizeShortcode(emojiCode);
    const problem = shortcodeProblem(clean);
    if (problem) return setEmojiErr(problem);

    setEmojiBusy(true);
    setEmojiErr(null);
    const form = new FormData();
    form.set("kind", "emoji");
    form.set("shortcode", clean);
    form.set("file", emojiFile);

    try {
      const res = await fetch("/api/assets", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { emoji?: CustomEmojiItem; message?: string } | null;
      if (!res.ok || !data?.emoji) {
        setEmojiErr(data?.message ?? "Could not upload custom emoji.");
        setEmojiBusy(false);
        return;
      }
      addEmoji(data.emoji);
      showToast(`Added :${data.emoji.shortcode}:`);
      setEmojiCode("");
      setEmojiFile(null);
      if (emojiPreview) {
        URL.revokeObjectURL(emojiPreview);
        setEmojiPreview(null);
      }
      setEmojiBusy(false);
    } catch {
      setEmojiErr("Could not upload custom emoji.");
      setEmojiBusy(false);
    }
  }

  async function deleteEmoji(item: CustomEmojiItem) {
    const res = await fetch("/api/assets", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "emoji", id: item.id }),
    });
    if (!res.ok) {
      showToast("Could not delete emoji.");
      return;
    }
    removeEmoji(item.id);
    showToast(`Deleted :${item.shortcode}:`);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    if (status.state === "invalid" || status.state === "taken") return setError(note.error!);
    if (displayName.trim().length > DISPLAY_NAME_MAX) return setError(`Use at most ${DISPLAY_NAME_MAX} characters for your name.`);
    if (bio.length > BIO_MAX) return setError(`Use at most ${BIO_MAX} characters for your bio.`);

    setBusy(true);
    const cleanUsername = normalizeUsername(username);
    const cleanName = displayName.trim();
    const res = await callRpc("update_profile", {
      display_name: cleanName,
      username: cleanUsername,
      bio: bio.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      return setError(accountErrorText(res.code));
    }
    syncSessionProfile({ displayName: cleanName || cleanUsername, username: cleanUsername });
    setSaved(true);
    router.refresh();
  }

  return (
    <div>
      <Section title="Picture" description="Upload a PNG, JPG, WebP, or animated GIF up to 5 MB.">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar name={displayName || profile.username} url={avatarUrl} size={96} />
          <input
            ref={avatarInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            disabled={disabled || avatarBusy}
            onChange={(e) => onAvatarPick(e)}
          />
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={disabled || avatarBusy}
                onClick={() => avatarInput.current?.click()}
                className="btn-ghost juicy-btn"
              >
                {avatarBusy ? "Working..." : "Change picture"}
              </button>
              {avatarUrl && (
                <button
                  type="button"
                  disabled={disabled || avatarBusy}
                  onClick={() => void openAdjustCurrentAvatar()}
                  data-avatar-adjust-btn
                  className="btn-ghost juicy-btn"
                >
                  Adjust
                </button>
              )}
              {avatarUrl && (
                <button
                  type="button"
                  disabled={disabled || avatarBusy}
                  onClick={() => void removeAvatar()}
                  className="btn-ghost text-error"
                >
                  Remove
                </button>
              )}
            </div>
            {avatarErr && <p className="text-[13px] text-error">{avatarErr}</p>}
          </div>
        </div>
      </Section>

      {avatarDraft && (
        <AvatarAdjustModal
          key={`${avatarDraft.name}-${avatarDraft.size}-${avatarDraft.lastModified}`}
          file={avatarDraft}
          busy={avatarBusy}
          onCancel={() => {
            if (!avatarBusy) setAvatarDraft(null);
          }}
          onSave={(cropped) => void uploadAvatarFile(cropped)}
          onUseOriginalGif={(gif) => void uploadAvatarFile(gif)}
        />
      )}

      <form onSubmit={save}>
        <Section title="Name and username" description="Your name and username are public.">
          <div className="max-w-[440px] space-y-5">
            <TextField
              label="Name"
              value={displayName}
              maxLength={DISPLAY_NAME_MAX}
              disabled={disabled}
              onChange={(e) => setDisplayName(e.target.value)}
            />
            <TextField
              label="Username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={25}
              value={username}
              disabled={disabled}
              onChange={(e) => setUsername(e.target.value)}
              hint={normalizeUsername(username) === profile.username ? "Your current username" : note.hint}
              error={note.error}
            />
          </div>
        </Section>

        <Section title="About" description="Tell viewers about yourself. Custom emojis and GIFs work here too.">
          <div className="max-w-[560px]">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[13px] font-medium text-text">Bio</span>
              <EmojiGifPicker
                signedIn={!disabled}
                allowGif
                gifMode="token"
                placement="bottom"
                align="right"
                disabled={disabled}
                onSelectText={insertIntoBio}
              />
            </div>
            <textarea
              ref={bioRef}
              aria-label="Bio"
              className="field min-h-[120px] text-[14px]"
              maxLength={BIO_MAX}
              value={bio}
              disabled={disabled}
              onChange={(e) => setBio(e.target.value)}
            />
            <p className="mt-1 text-right text-[12px] text-text-2">
              {bio.length}/{BIO_MAX}
            </p>
          </div>
        </Section>

        <div className="flex items-center justify-end gap-4 py-4">
          {saved && !dirty && <span className="text-[14px] text-text-2">Saved</span>}
          <FormError message={error} />
          <button type="submit" disabled={disabled || busy || !dirty} className="btn-primary">
            {busy ? "Saving" : "Save"}
          </button>
        </div>
      </form>

      <Section
        title="Custom emojis"
        description="Upload custom emojis up to 512 KB. Anyone who follows you can use them globally across comments, messages, captions, and bios."
      >
        <div className="max-w-[560px] space-y-4">
          <form onSubmit={createEmoji} className="flex flex-wrap items-center gap-3 rounded-2xl border border-divider bg-hover p-3">
            <button
              type="button"
              disabled={disabled || emojiBusy}
              onClick={() => emojiInput.current?.click()}
              className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-dashed border-divider bg-surface text-text-2 hover:border-[var(--brand)]"
              aria-label="Choose custom emoji image"
            >
              {emojiPreview ? (
                // eslint-disable-next-line @next/next/no-img-element -- local blob preview
                <img src={emojiPreview} alt="" className="h-9 w-9 object-contain" />
              ) : (
                <PlusIcon className="h-5 w-5" />
              )}
            </button>
            <input
              ref={emojiInput}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              disabled={disabled || emojiBusy}
              onChange={onEmojiFilePick}
            />
            <div className="min-w-[160px] flex-1">
              <input
                aria-label="Emoji shortcode"
                placeholder="shortcode (letters, numbers, _)"
                value={emojiCode}
                maxLength={24}
                autoCapitalize="none"
                spellCheck={false}
                disabled={disabled || emojiBusy}
                onChange={(e) => setEmojiCode(e.target.value)}
                className="field !h-10 text-[14px]"
              />
            </div>
            <button
              type="submit"
              disabled={disabled || emojiBusy || !emojiFile || !emojiCode.trim()}
              className="btn-primary !h-10"
            >
              {emojiBusy ? "Adding" : "Add emoji"}
            </button>
          </form>

          {emojiErr && <p className="text-[13px] text-error">{emojiErr}</p>}

          {myEmojis.length === 0 ? (
            <p className="text-[13px] text-text-2">You have not uploaded any custom emojis yet.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {myEmojis.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-divider bg-surface px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {/* eslint-disable-next-line @next/next/no-img-element -- custom emoji asset */}
                    <img src={item.imageUrl} alt={`:${item.shortcode}:`} className="h-8 w-8 shrink-0 object-contain" />
                    <span className="truncate font-mono text-[13px] text-text">:{item.shortcode}:</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete :${item.shortcode}:`}
                    disabled={disabled}
                    onClick={() => void deleteEmoji(item)}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-text-2 hover:bg-hover hover:text-error"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Section>

      <Section title="Notifications" description="Play a sound when you get new direct messages, likes, comments, replies, or followers.">
        <div className="flex max-w-[560px] flex-wrap items-center justify-between gap-4 rounded-2xl border border-divider bg-hover px-4 py-3.5">
          <div>
            <p className="text-[14px] font-medium text-text">Notification sounds</p>
            <p className="text-[12px] text-text-2">Chimes for incoming DMs and all activity alerts</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={disabled}
              onClick={() => playNotificationSound("notify", { force: true })}
              className="btn-ghost !h-8 !px-3 text-[12px]"
            >
              Test sound
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={notifySounds}
              aria-label="Notification sounds"
              disabled={disabled}
              onClick={() => {
                const next = !notifySounds;
                setNotifySounds(next);
                if (next) playNotificationSound("success", { force: true });
                showToast(next ? "Notification sounds on" : "Notification sounds off");
              }}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                notifySounds ? "bg-[#22c55e]" : "bg-active"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  notifySounds ? "translate-x-[22px]" : "translate-x-[2px]"
                }`}
              />
            </button>
          </div>
        </div>
      </Section>

      <Section title="Delete account" description="Removes your profile, your clips and your sign in for good.">
        <DeleteAccount username={profile.username} disabled={disabled} />
      </Section>
    </div>
  );
}
