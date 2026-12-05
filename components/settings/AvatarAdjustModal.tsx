"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import {
  AVATAR_HEIGHT_MAX,
  AVATAR_HEIGHT_MIN,
  AVATAR_ROTATE_MAX,
  AVATAR_ROTATE_MIN,
  AVATAR_ZOOM_MAX,
  AVATAR_ZOOM_MIN,
  DEFAULT_AVATAR_ADJUST,
  clampAvatarAdjust,
  computeAvatarDrawRect,
  normalizeRotateDeg,
  type AvatarAdjustState,
  type AvatarBackdrop,
} from "@/lib/accounts/avatar-crop";
import { CloseIcon } from "../icons";

const PREVIEW_SIZE = 272;
const EXPORT_SIZE = 512;

function drawAdjustedAvatar(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  size: number,
  adjust: AvatarAdjustState,
) {
  const { drawW, drawH, centerX, centerY, rad } = computeAvatarDrawRect({
    imgWidth: img.naturalWidth || img.width || size,
    imgHeight: img.naturalHeight || img.height || size,
    canvasSize: size,
    adjust,
  });

  ctx.clearRect(0, 0, size, size);

  if (adjust.bg === "dark") {
    ctx.fillStyle = "#111215";
    ctx.fillRect(0, 0, size, size);
  } else if (adjust.bg === "light") {
    ctx.fillStyle = "#f4f4f6";
    ctx.fillRect(0, 0, size, size);
  } else {
    ctx.fillStyle = "#111215";
    ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.filter = `blur(${Math.max(12, Math.round(size * 0.05))}px) brightness(0.65)`;
    const bgScale = Math.max(size / Math.max(1, img.naturalWidth), size / Math.max(1, img.naturalHeight)) * 1.15;
    const bw = img.naturalWidth * bgScale;
    const bh = img.naturalHeight * bgScale;
    ctx.drawImage(img, (size - bw) / 2, (size - bh) / 2, bw, bh);
    ctx.restore();
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.translate(centerX, centerY);
  ctx.rotate(rad);
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

export function AvatarAdjustModal({
  file,
  busy,
  onCancel,
  onSave,
  onUseOriginalGif,
}: {
  file: File;
  busy?: boolean;
  onCancel: () => void;
  onSave: (croppedFile: File) => void;
  onUseOriginalGif?: (gifFile: File) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const [adjust, setAdjust] = useState<AvatarAdjustState>(DEFAULT_AVATAR_ADJUST);
  const [loadedFile, setLoadedFile] = useState<File | null>(null);
  const [errorFile, setErrorFile] = useState<{ file: File; message: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loaded = loadedFile === file;
  const loadError = errorFile?.file === file ? errorFile.message : null;
  const isGif = file.type.toLowerCase() === "image/gif";

  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      if (!active) return;
      imgRef.current = img;
      setLoadedFile(file);
    };
    img.onerror = () => {
      if (!active) return;
      setErrorFile({ file, message: "Could not read this image file." });
    };
    img.src = url;
    return () => {
      active = false;
      imgRef.current = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const paintPreview = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !loaded) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawAdjustedAvatar(ctx, img, PREVIEW_SIZE, adjust);
  }, [adjust, loaded]);

  useEffect(() => {
    paintPreview();
  }, [paintPreview]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy && !exporting) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, exporting, onCancel]);

  function onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (!loaded || busy || exporting) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: adjust.offsetX,
      origY: adjust.offsetY,
    };
  }

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!dragRef.current) return;
    const dx = (e.clientX - dragRef.current.startX) / (PREVIEW_SIZE * 0.5);
    const dy = (e.clientY - dragRef.current.startY) / (PREVIEW_SIZE * 0.5);
    setAdjust((prev) =>
      clampAvatarAdjust({
        ...prev,
        offsetX: dragRef.current!.origX + dx,
        offsetY: dragRef.current!.origY + dy,
      }),
    );
  }

  function onPointerUp(e: PointerEvent<HTMLCanvasElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (e: globalThis.WheelEvent) => {
      if (!loaded) return;
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.08 : -0.08;
      setAdjust((prev) => clampAvatarAdjust({ ...prev, zoom: Number((prev.zoom + step).toFixed(2)) }));
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", handleWheel);
  }, [loaded]);

  async function applyCropped() {
    const img = imgRef.current;
    if (!img || !loaded || busy || exporting) return;
    setExporting(true);
    try {
      const out = document.createElement("canvas");
      out.width = EXPORT_SIZE;
      out.height = EXPORT_SIZE;
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      drawAdjustedAvatar(ctx, img, EXPORT_SIZE, adjust);

      const blob = await new Promise<Blob>((resolve, reject) => {
        out.toBlob(
          (b) => {
            if (b) return resolve(b);
            out.toBlob(
              (png) => (png ? resolve(png) : reject(new Error("Export failed"))),
              "image/png",
            );
          },
          "image/webp",
          0.92,
        );
      });

      const ext = blob.type === "image/png" ? "png" : "webp";
      const edited = new File([blob], `avatar.${ext}`, { type: blob.type || "image/webp" });
      onSave(edited);
    } catch {
      setErrorFile({ file, message: "Could not export your adjusted picture." });
      setExporting(false);
    }
  }

  const working = Boolean(busy || exporting);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Adjust profile picture"
      data-avatar-adjust-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-[540px] overflow-hidden rounded-3xl border border-divider bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-divider px-5 py-4">
          <div>
            <h2 className="text-[17px] font-semibold text-text">Adjust profile picture</h2>
            <p className="text-[12px] text-text-2">Drag to position, scroll to zoom, or edit height and rotation.</p>
          </div>
          <button
            type="button"
            disabled={working}
            onClick={onCancel}
            aria-label="Close adjustment dialog"
            className="grid h-9 w-9 place-items-center rounded-full text-text-2 hover:bg-hover hover:text-text"
          >
            <CloseIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[82vh] overflow-y-auto px-5 py-5">
          {loadError ? (
            <div className="rounded-2xl border border-divider bg-hover p-6 text-center">
              <p className="text-[14px] text-error">{loadError}</p>
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-[272px_1fr] sm:items-start">
              <div className="mx-auto flex flex-col items-center gap-3">
                <div className="relative h-[272px] w-[272px] overflow-hidden rounded-2xl border border-divider bg-[#111215]">
                  <canvas
                    ref={canvasRef}
                    width={PREVIEW_SIZE}
                    height={PREVIEW_SIZE}
                    data-avatar-crop-canvas
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    className={`h-full w-full touch-none ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
                  />
                  {/* Circular mask preview */}
                  <div
                    aria-hidden
                    className="pointer-events-none absolute inset-0 rounded-full ring-[80px] ring-black/55 border-2 border-white/75"
                  />
                  {dragging && (
                    <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                      {Array.from({ length: 9 }).map((_, idx) => (
                        <div key={idx} className="border border-white/15" />
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5" role="group" aria-label="Backdrop fill">
                  {(
                    [
                      ["blur", "Blur"],
                      ["dark", "Dark"],
                      ["light", "Light"],
                    ] as [AvatarBackdrop, string][]
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      disabled={working}
                      onClick={() => setAdjust((p) => clampAvatarAdjust({ ...p, bg: value }))}
                      className={`h-8 rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${
                        adjust.bg === value
                          ? "border-[var(--brand)] bg-hover text-text"
                          : "border-divider text-text-2 hover:text-text"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3.5 text-[13px]">
                <label className="block">
                  <span className="flex justify-between text-text-2">
                    <span className="font-medium text-text">Zoom</span>
                    <span className="tabular-nums">{Math.round(adjust.zoom * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    aria-label="Zoom"
                    min={AVATAR_ZOOM_MIN}
                    max={AVATAR_ZOOM_MAX}
                    step={0.02}
                    value={adjust.zoom}
                    disabled={working || !loaded}
                    onChange={(e) => setAdjust((p) => clampAvatarAdjust({ ...p, zoom: Number(e.target.value) }))}
                    className="mt-1.5 w-full accent-[var(--brand)]"
                  />
                </label>

                <label className="block">
                  <span className="flex justify-between text-text-2">
                    <span className="font-medium text-text">Height</span>
                    <span className="tabular-nums">{Math.round(adjust.heightScale * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    aria-label="Height"
                    min={AVATAR_HEIGHT_MIN}
                    max={AVATAR_HEIGHT_MAX}
                    step={0.02}
                    value={adjust.heightScale}
                    disabled={working || !loaded}
                    onChange={(e) => setAdjust((p) => clampAvatarAdjust({ ...p, heightScale: Number(e.target.value) }))}
                    className="mt-1.5 w-full accent-[var(--brand)]"
                  />
                </label>

                <label className="block">
                  <span className="flex justify-between text-text-2">
                    <span className="font-medium text-text">Vertical position</span>
                    <span className="tabular-nums">{Math.round(adjust.offsetY * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    aria-label="Vertical position"
                    min={-1}
                    max={1}
                    step={0.02}
                    value={adjust.offsetY}
                    disabled={working || !loaded}
                    onChange={(e) => setAdjust((p) => clampAvatarAdjust({ ...p, offsetY: Number(e.target.value) }))}
                    className="mt-1.5 w-full accent-[var(--brand)]"
                  />
                </label>

                <label className="block">
                  <span className="flex justify-between text-text-2">
                    <span className="font-medium text-text">Horizontal position</span>
                    <span className="tabular-nums">{Math.round(adjust.offsetX * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    aria-label="Horizontal position"
                    min={-1}
                    max={1}
                    step={0.02}
                    value={adjust.offsetX}
                    disabled={working || !loaded}
                    onChange={(e) => setAdjust((p) => clampAvatarAdjust({ ...p, offsetX: Number(e.target.value) }))}
                    className="mt-1.5 w-full accent-[var(--brand)]"
                  />
                </label>

                <label className="block">
                  <span className="flex justify-between text-text-2">
                    <span className="font-medium text-text">Rotate</span>
                    <span className="tabular-nums">{adjust.rotate}°</span>
                  </span>
                  <input
                    type="range"
                    aria-label="Rotate"
                    min={AVATAR_ROTATE_MIN}
                    max={AVATAR_ROTATE_MAX}
                    step={1}
                    value={adjust.rotate}
                    disabled={working || !loaded}
                    onChange={(e) => setAdjust((p) => clampAvatarAdjust({ ...p, rotate: Number(e.target.value) }))}
                    className="mt-1.5 w-full accent-[var(--brand)]"
                  />
                </label>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={working || !loaded}
                    onClick={() =>
                      setAdjust((p) => clampAvatarAdjust({ ...p, rotate: normalizeRotateDeg(p.rotate - 90) }))
                    }
                    className="btn-ghost !h-8 !px-3 text-[12px]"
                  >
                    -90°
                  </button>
                  <button
                    type="button"
                    disabled={working || !loaded}
                    onClick={() =>
                      setAdjust((p) => clampAvatarAdjust({ ...p, rotate: normalizeRotateDeg(p.rotate + 90) }))
                    }
                    className="btn-ghost !h-8 !px-3 text-[12px]"
                  >
                    +90°
                  </button>
                  <button
                    type="button"
                    disabled={working || !loaded}
                    onClick={() => setAdjust(DEFAULT_AVATAR_ADJUST)}
                    className="btn-ghost !h-8 !px-3 text-[12px]"
                  >
                    Reset
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-divider px-5 py-3.5">
          <button type="button" disabled={working} onClick={onCancel} className="btn-ghost">
            Cancel
          </button>
          {isGif && onUseOriginalGif && (
            <button
              type="button"
              disabled={working}
              onClick={() => onUseOriginalGif(file)}
              className="btn-ghost"
            >
              Keep animated GIF
            </button>
          )}
          <button
            type="button"
            disabled={working || !loaded || Boolean(loadError)}
            onClick={() => void applyCropped()}
            data-avatar-save
            className="btn-primary"
          >
            {working ? "Saving..." : isGif ? "Use adjusted frame" : "Save picture"}
          </button>
        </div>
      </div>
    </div>
  );
}
