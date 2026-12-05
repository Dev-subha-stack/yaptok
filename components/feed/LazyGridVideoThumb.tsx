"use client";

import { useEffect, useRef, useState } from "react";

const MAX_CONCURRENT = 2;
let activeCount = 0;
const waitQueue: (() => void)[] = [];
const capturedThumbCache = new Map<string, string>();

function acquireSlot(): Promise<void> {
  if (activeCount < MAX_CONCURRENT) {
    activeCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    waitQueue.push(() => {
      activeCount += 1;
      resolve();
    });
  });
}

function releaseSlot() {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) next();
}

/**
 * Loads a grid video thumbnail lazily when scrolled near the viewport, limiting
 * concurrent metadata pulls so creator profiles never flood /api/media or DB connections.
 * Once a lightweight poster frame is captured onto canvas, the video element unmounts.
 */
export function LazyGridVideoThumb({ src, coverAt }: { src: string; coverAt?: number | null }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(() => capturedThumbCache.get(src) ?? null);
  const [inView, setInView] = useState(false);
  const [slotGranted, setSlotGranted] = useState(false);

  useEffect(() => {
    if (thumbUrl || inView) return;
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin: "240px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [thumbUrl, inView]);

  useEffect(() => {
    if (!inView || thumbUrl) return;
    let cancelled = false;
    let released = false;

    const releaseOnce = () => {
      if (!released) {
        released = true;
        releaseSlot();
      }
    };

    void acquireSlot().then(() => {
      if (cancelled) {
        releaseOnce();
        return;
      }
      setSlotGranted(true);
    });

    const safetyTimer = setTimeout(releaseOnce, 6000);
    return () => {
      cancelled = true;
      clearTimeout(safetyTimer);
      releaseOnce();
    };
  }, [inView, thumbUrl]);

  const targetSec = typeof coverAt === "number" && Number.isFinite(coverAt) && coverAt >= 0 ? coverAt : 0.4;

  return (
    <div ref={rootRef} className="relative h-full w-full bg-[#121216]">
      {thumbUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- locally captured frame data URL
        <img
          src={thumbUrl}
          alt=""
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
        />
      ) : slotGranted ? (
        <video
          src={src}
          muted
          playsInline
          preload="metadata"
          crossOrigin="anonymous"
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            const seekTo =
              Number.isFinite(v.duration) && v.duration > 0
                ? Math.min(targetSec, Math.max(0.05, v.duration - 0.05))
                : 0.1;
            try {
              v.currentTime = seekTo;
            } catch {
              releaseSlot();
            }
          }}
          onSeeked={(e) => {
            const v = e.currentTarget;
            try {
              const vw = v.videoWidth || 270;
              const vh = v.videoHeight || 480;
              const scale = Math.min(1, 360 / Math.max(vw, vh));
              const cw = Math.max(2, Math.round(vw * scale));
              const ch = Math.max(2, Math.round(vh * scale));
              const canvas = document.createElement("canvas");
              canvas.width = cw;
              canvas.height = ch;
              const ctx = canvas.getContext("2d");
              if (ctx) {
                ctx.drawImage(v, 0, 0, cw, ch);
                const dataUrl = canvas.toDataURL("image/webp", 0.72);
                if (dataUrl && dataUrl.startsWith("data:image/")) {
                  if (capturedThumbCache.size > 200) {
                    const firstKey = capturedThumbCache.keys().next().value;
                    if (firstKey) capturedThumbCache.delete(firstKey);
                  }
                  capturedThumbCache.set(src, dataUrl);
                  setThumbUrl(dataUrl);
                }
              }
            } catch {
              // Keep the rendered video element if canvas read fails.
            } finally {
              releaseSlot();
            }
          }}
          onError={() => releaseSlot()}
        />
      ) : null}
    </div>
  );
}
