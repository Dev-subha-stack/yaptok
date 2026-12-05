"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { CameraIcon, CheckIcon, UploadIcon } from "@/components/icons";
import { EmojiGifPicker } from "@/components/rich/EmojiGifPicker";
import { clipLength } from "@/lib/feed/format";
import type { PublicSettings } from "@/lib/site/settings-core";
import { useUpload } from "@/lib/store/upload";
import { COMPRESS_PRESETS, COMPRESS_PRESET_ORDER } from "@/lib/upload/compress-rules";
import { ACCEPT, CAPTION_MAX, HASHTAGS_MAX, formatBytes, formatSpeed, parseHashtags, percentDone } from "@/lib/upload/rules";
import { Recorder } from "./Recorder";

function Bar({ value }: { value: number | null }) {
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--progress-track)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined}>
      <div
        className={`anim-sheen relative h-full overflow-hidden rounded-full bg-[var(--progress)] transition-[width] duration-300 ease-out ${value === null ? "w-1/3 animate-pulse" : ""}`}
        style={value === null ? undefined : { width: `${value}%` }}
      />
    </div>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="anim-fade-up mx-auto max-w-[480px] py-10 text-center" data-upload-step>
      <h2 className="text-[20px] font-semibold leading-7 text-text">{title}</h2>
      <div className="mt-4 space-y-3 text-[14px] leading-5 text-text-2">{children}</div>
    </div>
  );
}

/**
 * The upload page: pick or record a clip, write the caption and hashtags,
 * choose the cover frame, compress in the browser, and upload.
 */
export function Uploader({ settings, recordOn, blocked }: { settings: PublicSettings; recordOn: boolean; blocked: string | null }) {
  const s = useUpload();
  const input = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const captionRef = useRef<HTMLTextAreaElement>(null);
  const [dragging, setDragging] = useState(false);
  const [recording, setRecording] = useState(false);
  const limits = { maxBytes: settings.uploadMaxMb * 1024 * 1024, maxSeconds: settings.uploadMaxSeconds };

  function insertCaptionSnippet(snippet: string) {
    const el = captionRef.current;
    const start = el?.selectionStart ?? s.caption.length;
    const end = el?.selectionEnd ?? s.caption.length;
    const prefix = start > 0 && !/\s$/.test(s.caption.slice(0, start)) ? " " : "";
    const next = (s.caption.slice(0, start) + prefix + snippet + s.caption.slice(end)).slice(0, CAPTION_MAX);
    s.edit({ caption: next });
    requestAnimationFrame(() => captionRef.current?.focus());
  }

  const busy = s.phase === "compressing" || s.phase === "signing" || s.phase === "uploading" || s.phase === "finishing";
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) s.choose(f, limits);
  }

  if (recording) {
    return (
      <Recorder
        maxSeconds={limits.maxSeconds}
        onCancel={() => setRecording(false)}
        onDone={(f) => {
          setRecording(false);
          s.choose(f, limits);
        }}
      />
    );
  }

  if (s.phase === "idle") {
    return (
      <div
        data-upload-pick
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`anim-fade-up mx-auto flex max-w-[560px] flex-col items-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-all duration-200 ${
          dragging ? "scale-[1.015] border-[var(--brand)] bg-hover shadow-[0_0_32px_rgba(252,106,57,0.14)]" : "border-divider"
        }`}
      >
        <span className="anim-float grid h-20 w-20 place-items-center rounded-full border border-divider bg-hover text-[var(--brand)] shadow-inner">
          <UploadIcon className="h-9 w-9" />
        </span>
        <h2 className="mt-5 text-[20px] font-medium leading-7 text-text">Post a clip</h2>
        <p className="mt-2 text-[14px] leading-5 text-text-2" data-upload-limits>
          Vertical works best. Up to {settings.uploadMaxSeconds} seconds and {formatBytes(limits.maxBytes)} after compression.
          <br />
          MP4, MOV, WebM or MKV, automatically compressed before upload.
        </p>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) s.choose(f, limits);
            e.target.value = "";
          }}
        />
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" onClick={() => input.current?.click()} className="btn-primary">
            Choose a video
          </button>
          {recordOn && (
            <button type="button" onClick={() => setRecording(true)} className="btn-ghost">
              <CameraIcon className="h-5 w-5" />
              Record
            </button>
          )}
        </div>
        {blocked && (
          <p role="status" className="mt-5 rounded-xl border border-divider bg-hover px-4 py-3 text-left text-[14px] text-text" data-upload-blocked>
            {blocked}
          </p>
        )}
        {s.notice && (
          <p role="alert" className="mt-4 text-[14px] text-error" data-upload-notice>
            {s.notice}
          </p>
        )}
      </div>
    );
  }

  if (s.phase === "editing") {
    const tags = parseHashtags(s.hashtagsText);
    const activePreset = COMPRESS_PRESETS[s.preset];
    return (
      <div className="anim-fade-up grid gap-6 desk:grid-cols-[280px_1fr]" data-upload-form>
        <div>
          <div className="mx-auto aspect-[9/16] w-full max-w-[280px] overflow-hidden rounded-2xl bg-black">
            {s.previewUrl && (
              <video
                ref={preview}
                src={s.previewUrl}
                muted
                loop
                playsInline
                controls
                preload="metadata"
                className="h-full w-full object-contain"
                onLoadedMetadata={(e) => s.setDuration(e.currentTarget.duration)}
              />
            )}
          </div>
          <label className="mx-auto mt-3 block max-w-[280px] text-[13px] text-text-2">
            <span className="flex justify-between">
              <span className="font-medium text-text">Cover frame</span>
              <span>{s.durationS ? `${clipLength(s.coverAt)} of ${clipLength(s.durationS)}` : "picked for you"}</span>
            </span>
            <input
              type="range"
              min={0}
              max={s.durationS ?? 0}
              step={0.1}
              disabled={!s.durationS}
              value={s.coverAt}
              data-cover-range
              onChange={(e) => {
                const at = Number(e.target.value);
                s.edit({ coverAt: at });
                if (preview.current) {
                  preview.current.pause();
                  preview.current.currentTime = at;
                }
              }}
              className="mt-2 w-full accent-[var(--brand)]"
            />
            <span className="mt-1 block">Slide to the frame people see first, in the feed and on your profile.</span>
          </label>
        </div>

        <div className="min-w-0 space-y-5">
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[13px] text-text-2">
              <label htmlFor="upload-caption" className="font-medium text-text">
                Caption
              </label>
              <div className="flex items-center gap-2">
                <EmojiGifPicker
                  signedIn={blocked === null}
                  allowGif
                  gifMode="token"
                  placement="bottom"
                  align="right"
                  onSelectText={insertCaptionSnippet}
                />
                <span>
                  {s.caption.length}/{CAPTION_MAX}
                </span>
              </div>
            </div>
            <textarea
              id="upload-caption"
              ref={captionRef}
              className="field min-h-[110px] text-[15px]"
              placeholder="What is this clip about? Custom emojis and GIFs work here."
              maxLength={CAPTION_MAX}
              value={s.caption}
              onChange={(e) => s.edit({ caption: e.target.value })}
            />
          </div>

          <label className="block">
            <span className="mb-1.5 flex justify-between text-[13px] text-text-2">
              <span className="font-medium text-text">Hashtags</span>
              <span>
                {tags.length}/{HASHTAGS_MAX}
              </span>
            </span>
            <input
              className="field text-[15px]"
              placeholder="cats funny first_clip"
              autoCapitalize="none"
              spellCheck={false}
              value={s.hashtagsText}
              onChange={(e) => s.edit({ hashtagsText: e.target.value })}
            />
            <span className="mt-2 flex min-h-[22px] flex-wrap gap-1.5" data-hashtag-chips>
              {tags.length === 0 ? (
                <span className="text-[13px] text-text-2">Letters, numbers and underscores. Separate them with spaces.</span>
              ) : (
                tags.map((t) => (
                  <span key={t} className="pill !text-[var(--link)]">
                    #{t}
                  </span>
                ))
              )}
            </span>
          </label>

          <section className="rounded-2xl border border-divider bg-hover/60 p-3.5" data-compression-panel>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[13px] font-medium text-text">Client compression</p>
                <p className="text-[12px] text-text-2">{activePreset.description}</p>
              </div>
              {s.compressState === "running" ? (
                <span className="text-[12px] font-medium text-[var(--brand)] tabular-nums">
                  Compressing {s.compressProgress}%
                </span>
              ) : s.compressState === "done" && s.savedPercent > 0 && s.compressedBytes !== null ? (
                <span className="rounded-md bg-[color-mix(in_srgb,var(--ok)_16%,transparent)] px-2 py-0.5 text-[12px] font-semibold text-ok tabular-nums" data-compression-savings>
                  {formatBytes(s.originalBytes)} -&gt; {formatBytes(s.compressedBytes)} (-{s.savedPercent}%)
                </span>
              ) : (
                <span className="text-[12px] text-text-2 tabular-nums">
                  {formatBytes(s.total)}
                </span>
              )}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4" role="group" aria-label="Compression quality">
              {COMPRESS_PRESET_ORDER.map((id) => {
                const p = COMPRESS_PRESETS[id];
                const selected = s.preset === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => s.setPreset(id)}
                    aria-pressed={selected}
                    data-compress-preset={id}
                    className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? "border-[var(--brand)] bg-surface text-text"
                        : "border-divider bg-transparent text-text-2 hover:bg-surface/60 hover:text-text"
                    }`}
                  >
                    <span className="block text-[12px] font-semibold">{p.label}</span>
                  </button>
                );
              })}
            </div>

            {s.compressState === "running" && (
              <div className="mt-2.5">
                <Bar value={s.compressProgress} />
              </div>
            )}
            {s.compressNote && (
              <p className="mt-2 text-[12px] text-text-2">{s.compressNote}</p>
            )}
          </section>

          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-text">Who can see it</legend>
            <div className="flex gap-2">
              {(
                [
                  ["public", "Everyone"],
                  ["private", "Only me"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={`flex h-10 cursor-pointer items-center gap-2 rounded-full border px-4 text-[14px] ${s.visibility === value ? "border-[var(--brand)] bg-hover text-text" : "border-divider text-text-2"}`}
                >
                  <input type="radio" name="visibility" value={value} checked={s.visibility === value} onChange={() => s.edit({ visibility: value })} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          {s.error && (
            <p role="alert" className="rounded-xl border border-divider bg-hover px-4 py-3 text-[13px] text-error" data-upload-inline-error>
              {s.error}
            </p>
          )}
          {blocked && (
            <p role="status" className="rounded-xl border border-divider bg-hover px-4 py-3 text-[14px] text-text" data-upload-blocked>
              {blocked}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button type="button" onClick={() => s.post()} disabled={blocked !== null} className="btn-primary min-w-[120px]" data-upload-post>
              {s.compressState === "running" ? "Compress & post" : "Post"}
            </button>
            <button type="button" onClick={() => s.reset()} className="btn-ghost">
              Discard
            </button>
            <span className="truncate text-[13px] text-text-2">
              {s.fileName} · {formatBytes(s.total)}
            </span>
          </div>
        </div>
      </div>
    );
  }

  if (busy) {
    const pct = s.phase === "compressing" ? s.compressProgress : percentDone(s.sent, s.total);
    const title =
      s.phase === "compressing"
        ? "Compressing your clip"
        : s.phase === "finishing"
          ? "Almost there"
          : "Uploading your clip";
    return (
      <Step title={title}>
        <Bar value={s.phase === "signing" ? null : pct} />
        <p>
          {s.phase === "compressing"
            ? `${pct}% · ${COMPRESS_PRESETS[s.preset].label} (${formatBytes(s.originalBytes)})`
            : s.phase === "signing"
              ? "Getting ready"
              : `${pct}% · ${formatBytes(s.sent)} of ${formatBytes(s.total)}${s.speed > 0 ? ` · ${formatSpeed(s.speed)}` : ""}`}
        </p>
        <p>
          {s.phase === "compressing"
            ? "Shrinking your video in the browser before uploading."
            : "Keep this page open until the upload is done."}
        </p>
        <button type="button" onClick={() => void s.cancel()} className="btn-ghost">
          Cancel
        </button>
      </Step>
    );
  }

  if (s.phase === "processing") {
    return (
      <Step title="Processing your clip">
        <Bar value={s.progress} />
        <p data-upload-line>{s.line ?? "Waiting to process"}</p>
        <p>The upload is done. You can leave this page; the clip goes live by itself when it is ready.</p>
        <button type="button" onClick={() => s.reset()} className="btn-ghost">
          Post another
        </button>
      </Step>
    );
  }

  if (s.phase === "live") {
    return (
      <Step title="Your clip is live">
        <span className="anim-pop mx-auto grid h-16 w-16 place-items-center rounded-full bg-[color-mix(in_srgb,var(--ok)_18%,transparent)] text-ok">
          <CheckIcon className="h-8 w-8" />
        </span>
        <div className="flex justify-center gap-2 pt-2">
          {s.videoId && (
            <Link href={`/v/${s.videoId}`} className="btn-primary">
              Watch it
            </Link>
          )}
          <button type="button" onClick={() => s.reset()} className="btn-ghost">
            Post another
          </button>
        </div>
      </Step>
    );
  }

  return (
    <Step title="That did not work">
      <p role="alert" className="text-error" data-upload-error>
        {s.error}
      </p>
      <button type="button" onClick={() => s.reset()} className="btn-primary">
        Try again
      </button>
    </Step>
  );
}
