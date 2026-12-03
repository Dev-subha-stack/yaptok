"use client";

import type Hls from "hls.js";
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { HeartIcon, PlayIcon } from "@/components/icons";
import { clipLength } from "@/lib/feed/format";
import { DOUBLE_TAP_MS, FAST_RATE, HOLD_MS, holdAction, isDoubleTap, movedTooFar, scrubTime, type HoldAction } from "@/lib/feed/gestures";

/** Safari (desktop and iOS) plays HLS itself; everybody else gets hls.js. */
function preferNative(video: HTMLVideoElement): boolean {
  if (!video.canPlayType("application/vnd.apple.mpegurl")) return false;
  const ua = navigator.userAgent;
  return /safari/i.test(ua) && !/chrome|chromium|crios|android|edg/i.test(ua);
}

function isHlsSource(src: string): boolean {
  return src.split("?")[0].toLowerCase().endsWith(".m3u8");
}

export type ClipPlayerHandle = { togglePlay: () => void };

type Burst = { id: number; x: number; y: number; tilt: number };

/**
 * One clip's video. Plays both HLS playlists and direct R2 video objects
 * (MP4, MOV, WebM, MKV), with tap-coordinate spring heart bursts and smooth
 * gesture scrubbing.
 */
export function ClipPlayer({
  src,
  poster,
  mode,
  muted,
  cover = true,
  gestures = false,
  scrub = false,
  ref,
  onWatched,
  onDoubleTap,
  onSoundBlocked,
}: {
  src: string | null;
  poster: string | null;
  mode: "active" | "preload" | "poster";
  muted: boolean;
  /** Fill the frame (vertical clips) or show the whole picture with bars (wide ones). */
  cover?: boolean;
  /** Double tap to like, hold to pause, hold right for 2x (the gestures flag). */
  gestures?: boolean;
  /** The bar can be dragged (the scrub flag). */
  scrub?: boolean;
  ref?: Ref<ClipPlayerHandle>;
  /** Called with the seconds played when the clip leaves the screen. */
  onWatched?: (seconds: number) => void;
  onDoubleTap?: () => void;
  /** The browser refused to start with sound: the player muted itself. */
  onSoundBlocked?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const [held, setHeld] = useState<HoldAction | null>(null);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [scrubbing, setScrubbing] = useState<{ at: number; total: number } | null>(null);
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> | undefined } | null>(null);
  const lastTap = useRef(0);
  const burstSeq = useRef(0);
  const single = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const swallowClick = useRef(false);
  const open = mode !== "poster" && src !== null;
  const active = mode === "active";

  // Open the stream for the clip on screen and the next one; let it go otherwise.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !open || !src) return;
    let hls: Hls | null = null;
    let cancelled = false;
    setFailed(false);

    if (!isHlsSource(src) || preferNative(video)) {
      video.preload = "auto";
      video.src = src;
    } else {
      void import("hls.js").then(({ default: HlsClass }) => {
        if (cancelled) return;
        if (!HlsClass.isSupported()) {
          video.src = src;
          return;
        }
        hls = new HlsClass({ maxBufferLength: 10, backBufferLength: 10, capLevelToPlayerSize: true });
        hls.on(HlsClass.Events.ERROR, (_e, data) => {
          if (!data.fatal || !hls) return;
          if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR) hls.startLoad();
          else if (data.type === HlsClass.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
          else setFailed(true);
        });
        hls.loadSource(new URL(src, window.location.href).toString());
        hls.attachMedia(video);
      });
    }
    return () => {
      cancelled = true;
      video.pause();
      hls?.destroy();
      video.removeAttribute("src");
      video.load();
      setProgress(0);
    };
  }, [open, src]);

  // Play while on screen; pause and rewind when it is the one waiting.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !open) return;
    if (!active) {
      video.pause();
      return;
    }
    let cancelled = false;
    const play = () => {
      video.muted = muted;
      video.play().catch((err: unknown) => {
        if (cancelled) return;
        if (!video.muted && err instanceof DOMException && err.name === "NotAllowedError") {
          video.muted = true;
          onSoundBlocked?.();
          video.play().catch(() => !cancelled && setPaused(true));
        } else if (!(err instanceof DOMException && err.name === "AbortError")) setPaused(true);
      });
    };
    play();
    video.addEventListener("canplay", play, { once: true });
    return () => {
      cancelled = true;
      video.removeEventListener("canplay", play);
      onWatched?.(video.currentTime);
      video.pause();
      try {
        video.currentTime = 0;
      } catch {
        // Not seekable yet.
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted, mode]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video || !active) return;
    if (video.paused) void video.play().catch(() => setPaused(true));
    else video.pause();
  };
  useImperativeHandle(ref, () => ({ togglePlay }));

  const endHold = () => {
    const video = videoRef.current;
    clearTimeout(press.current?.timer);
    press.current = null;
    if (!held || !video) return;
    if (held === "fast") video.playbackRate = 1;
    else void video.play().catch(() => setPaused(true));
    setHeld(null);
    swallowClick.current = true;
  };

  const seekTo = (clientX: number, bar: HTMLElement) => {
    const video = videoRef.current;
    if (!video) return;
    const box = bar.getBoundingClientRect();
    const t = scrubTime(clientX, box.left, box.width, video.duration);
    video.currentTime = t;
    setScrubbing({ at: t, total: video.duration });
    setProgress(video.duration > 0 ? t / video.duration : 0);
  };

  function spawnBurst(clientX: number, clientY: number, el: HTMLElement) {
    const box = el.getBoundingClientRect();
    const x = box.width > 0 ? Math.min(84, Math.max(16, ((clientX - box.left) / box.width) * 100)) : 50;
    const y = box.height > 0 ? Math.min(82, Math.max(18, ((clientY - box.top) / box.height) * 100)) : 50;
    const id = ++burstSeq.current;
    const tilt = id % 2 === 0 ? -12 : 10;
    setBursts((prev) => [...prev.slice(-4), { id, x, y, tilt }]);
    setTimeout(() => {
      setBursts((prev) => prev.filter((b) => b.id !== id));
    }, 820);
  }

  return (
    <div className="absolute inset-0" data-clip-player={mode}>
      <video
        ref={videoRef}
        poster={poster ?? undefined}
        loop
        playsInline
        muted={muted}
        preload={open ? "auto" : "none"}
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onError={() => {
          if (open && src) setFailed(true);
        }}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.duration > 0) setProgress(v.currentTime / v.duration);
        }}
        className={`h-full w-full bg-black ${cover ? "object-cover" : "object-contain"}`}
      />
      <button
        type="button"
        aria-label={paused ? "Play" : "Pause"}
        data-clip-tap
        data-held={held ?? undefined}
        className="absolute inset-0 cursor-pointer select-none [-webkit-touch-callout:none]"
        onContextMenu={(e) => gestures && e.preventDefault()}
        onPointerDown={(e) => {
          if (!gestures || !active) return;
          const box = e.currentTarget.getBoundingClientRect();
          const action = holdAction(e.clientX - box.left, box.width);
          const timer = setTimeout(() => {
            const video = videoRef.current;
            if (!video || video.paused) return;
            if (action === "fast") video.playbackRate = FAST_RATE;
            else video.pause();
            setHeld(action);
          }, HOLD_MS);
          press.current = { x: e.clientX, y: e.clientY, timer };
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (p && !held && movedTooFar(e.clientX - p.x, e.clientY - p.y)) {
            clearTimeout(p.timer);
            press.current = null;
          }
        }}
        onPointerUp={endHold}
        onPointerCancel={endHold}
        onPointerLeave={endHold}
        onClick={(e) => {
          if (swallowClick.current) {
            swallowClick.current = false;
            return;
          }
          if (!gestures || e.detail === 0) return togglePlay();
          clearTimeout(single.current);
          if (isDoubleTap(e.timeStamp, lastTap.current)) {
            lastTap.current = 0;
            spawnBurst(e.clientX, e.clientY, e.currentTarget);
            onDoubleTap?.();
            return;
          }
          lastTap.current = e.timeStamp;
          single.current = setTimeout(togglePlay, DOUBLE_TAP_MS);
        }}
      >
        {bursts.map((b) => (
          <span
            key={b.id}
            aria-hidden
            data-heart-burst
            className="pointer-events-none absolute"
            style={{ left: `${b.x}%`, top: `${b.y}%`, ["--burst-tilt" as string]: `${b.tilt}deg` }}
          >
            <span className="burst-ring absolute left-1/2 top-1/2 h-24 w-24 rounded-full border-2 border-[var(--brand)]/80" />
            <span className="heart-burst absolute left-1/2 top-1/2">
              <HeartIcon className="h-24 w-24 text-[var(--brand)] drop-shadow-[0_10px_28px_rgba(252,106,57,0.65)]" />
            </span>
          </span>
        ))}
        {held === "fast" && (
          <span className="over-video anim-pop absolute left-1/2 top-6 -translate-x-1/2 rounded-full border border-white/15 bg-black/65 px-3.5 py-1 text-[13px] font-semibold text-white backdrop-blur-md">
            2x speed
          </span>
        )}
        {active && paused && !held && scrubbing === null && !failed && src && (
          <span className="anim-pop absolute left-1/2 top-1/2 grid h-[72px] w-[72px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/15 bg-black/50 backdrop-blur-md shadow-2xl">
            <PlayIcon className="h-10 w-10 translate-x-0.5 text-white" />
          </span>
        )}
      </button>
      {(failed || !src) && active && (
        <p className="over-video pointer-events-none absolute inset-x-6 top-1/2 -translate-y-1/2 text-center text-[14px] text-white">
          This clip can&apos;t play right now.
        </p>
      )}
      {active && !scrub && (
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
          <div className="h-full bg-[var(--brand)] transition-[width] duration-150" style={{ width: `${Math.round(progress * 1000) / 10}%` }} />
        </div>
      )}
      {active && scrub && (
        <div
          role="slider"
          tabIndex={0}
          aria-label="Position in the clip"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          data-no-swipe
          data-scrub
          className="group absolute inset-x-0 bottom-0 z-20 flex h-6 cursor-pointer touch-none items-end"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seekTo(e.clientX, e.currentTarget);
          }}
          onPointerMove={(e) => scrubbing !== null && seekTo(e.clientX, e.currentTarget)}
          onPointerUp={() => setScrubbing(null)}
          onPointerCancel={() => setScrubbing(null)}
          onKeyDown={(e) => {
            const video = videoRef.current;
            if (!video || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
            e.preventDefault();
            video.currentTime = Math.min(video.duration || 0, Math.max(0, video.currentTime + (e.key === "ArrowRight" ? 2 : -2)));
          }}
        >
          {scrubbing !== null && (
            <span className="over-video anim-pop absolute bottom-8 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-black/75 px-3.5 py-1 text-[14px] font-semibold tabular-nums text-white backdrop-blur-md">
              {clipLength(scrubbing.at)} / {clipLength(scrubbing.total)}
            </span>
          )}
          <div className={`w-full bg-white/25 transition-[height] duration-150 group-hover:h-[6px] ${scrubbing !== null ? "h-[6px]" : "h-[3px]"}`}>
            <div className="relative h-full bg-[var(--brand)]" style={{ width: `${Math.round(progress * 1000) / 10}%` }}>
              <span className="absolute right-0 top-1/2 h-3 w-3 -translate-y-1/2 translate-x-1/2 scale-0 rounded-full bg-white shadow-md transition-transform duration-150 group-hover:scale-100" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
