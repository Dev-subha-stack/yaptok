"use client";

import { BRAND, MARK_HEAD, MARK_LAYERS, MARK_STEM } from "@/lib/brand";
import { computeTargetDimensions } from "@/lib/upload/compress-rules";
import { clipDownloadUrl, type Clip } from "./types";
import { computeWatermarkLayout, watermarkedFilename } from "./watermark-rules";

export type WatermarkDownloadResult = {
  watermarked: boolean;
  filename: string;
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 4000);
}

function triggerDirectFallback(downloadUrl: string, filename: string) {
  const a = document.createElement("a");
  a.href = downloadUrl;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => a.remove(), 1000);
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawWatermarkOverlay(
  ctx: CanvasRenderingContext2D,
  videoWidth: number,
  videoHeight: number,
  timeSeconds: number,
  username: string,
  headPath: Path2D | null,
  stemPath: Path2D | null,
) {
  const box = computeWatermarkLayout({ videoWidth, videoHeight, timeSeconds, username });
  const radius = Math.round(box.height * 0.28);

  ctx.save();
  drawRoundedRect(ctx, box.x, box.y, box.width, box.height, radius);
  ctx.fillStyle = "rgba(7, 7, 7, 0.56)";
  ctx.fill();
  ctx.lineWidth = Math.max(1, box.fontSize * 0.08);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.stroke();

  // Draw crisp layered YapTok eighth-note logo mark on the left side of the badge.
  const logoX = box.x + box.padX;
  const logoY = box.y + (box.height - box.logoSize) / 2;
  const scale = box.logoSize / 24;
  if (headPath && stemPath) {
    for (const layer of MARK_LAYERS) {
      ctx.save();
      ctx.translate(logoX + layer.dx * scale, logoY + layer.dy * scale);
      ctx.scale(scale, scale);
      ctx.fillStyle =
        layer.tone === "light"
          ? BRAND.markLight
          : layer.tone === "dark"
            ? BRAND.markDark
            : BRAND.orange;
      ctx.fill(headPath);
      ctx.fill(stemPath);
      ctx.restore();
    }
  }

  const textX = logoX + box.logoSize + box.fontSize * 0.42;
  const brandSize = Math.round(box.fontSize * 0.92);
  const topY = box.y + box.padY + brandSize * 0.85;
  const handleY = topY + box.fontSize * 1.12;

  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
  ctx.shadowBlur = 4;
  ctx.font = `800 ${brandSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = BRAND.orange;
  ctx.fillText("Yap", textX, topY);
  const yapWidth = ctx.measureText("Yap").width;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("Tok", textX + yapWidth, topY);

  ctx.font = `600 ${box.fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = "rgba(255, 255, 255, 0.95)";
  ctx.fillText(box.handle, textX, handleY);
  ctx.restore();
}

/**
 * Downloads a clip and burns a bouncing YapTok logo + @username watermark onto
 * every video frame client-side via WebCodecs + mediabunny. Falls back safely to
 * direct download if WebCodecs encoding is unavailable.
 */
export async function downloadClipWithWatermark(
  clip: Pick<Clip, "id" | "status" | "hlsKey" | "author">,
  onProgress?: (percent: number) => void,
): Promise<WatermarkDownloadResult> {
  const downloadUrl = clipDownloadUrl(clip);
  if (!downloadUrl) {
    throw new Error("download_unavailable");
  }
  const fallbackName = watermarkedFilename(clip.author.username, clip.id, "video/mp4");

  try {
    onProgress?.(5);
    const res = await fetch(downloadUrl, { credentials: "include" });
    if (!res.ok) throw new Error("fetch_failed");
    const sourceBlob = await res.blob();
    if (!sourceBlob || sourceBlob.size === 0) throw new Error("empty_blob");

    const mb = await import("mediabunny");
    const input = new mb.Input({
      formats: mb.ALL_FORMATS,
      source: new mb.BlobSource(sourceBlob),
    });

    try {
      const videoTrack = await input.getPrimaryVideoTrack();
      if (!videoTrack) throw new Error("no_video_track");

      const rawWidth =
        (await videoTrack.getDisplayWidth().catch(() => 0)) ||
        (await videoTrack.getCodedWidth().catch(() => 0)) ||
        720;
      const rawHeight =
        (await videoTrack.getDisplayHeight().catch(() => 0)) ||
        (await videoTrack.getCodedHeight().catch(() => 0)) ||
        1280;
      const { width, height } = computeTargetDimensions(rawWidth, rawHeight, 1280, 720);
      const audioTrack = await input.getPrimaryAudioTrack();
      const sourceBps =
        (await videoTrack.getAverageBitrate().catch(() => null)) ??
        (await videoTrack.getBitrate().catch(() => null));
      const videoBps =
        typeof sourceBps === "number" && Number.isFinite(sourceBps) && sourceBps > 0
          ? Math.min(2_600_000, Math.max(850_000, Math.round(sourceBps)))
          : 1_800_000;

      const formatCandidates = [
        {
          makeFormat: () => new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
          videoCodecs: ["avc"] as const,
          audioCodecs: ["aac", "opus"] as const,
          mime: "video/mp4",
        },
        {
          makeFormat: () => new mb.WebMOutputFormat(),
          videoCodecs: ["vp9", "vp8"] as const,
          audioCodecs: ["opus", "vorbis"] as const,
          mime: "video/webm",
        },
      ];

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(2, Math.round(width));
      canvas.height = Math.max(2, Math.round(height));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no_canvas_ctx");

      const headPath = typeof Path2D !== "undefined" ? new Path2D(MARK_HEAD) : null;
      const stemPath = typeof Path2D !== "undefined" ? new Path2D(MARK_STEM) : null;

      for (const candidate of formatCandidates) {
        const encodableVideo = await mb.getFirstEncodableVideoCodec([...candidate.videoCodecs], {
          width: canvas.width,
          height: canvas.height,
          bitrate: videoBps,
        });
        if (!encodableVideo) continue;

        const encodableAudio = audioTrack
          ? await mb.getFirstEncodableAudioCodec([...candidate.audioCodecs], { bitrate: 96_000 })
          : null;

        const target = new mb.BufferTarget();
        const output = new mb.Output({
          format: candidate.makeFormat(),
          target,
        });

        const conversion = await mb.Conversion.init({
          input,
          output,
          showWarnings: false,
          video: {
            width: canvas.width,
            height: canvas.height,
            fit: "contain",
            frameRate: 30,
            codec: encodableVideo,
            quality: new mb.Quality({ bitrate: videoBps, bitrateMode: "variable" }),
            forceTranscode: true,
            processedWidth: canvas.width,
            processedHeight: canvas.height,
            process: (sample) => {
              ctx.clearRect(0, 0, canvas.width, canvas.height);
              sample.draw(ctx, 0, 0, canvas.width, canvas.height);
              drawWatermarkOverlay(
                ctx,
                canvas.width,
                canvas.height,
                sample.timestamp,
                clip.author.username,
                headPath,
                stemPath,
              );
              return canvas;
            },
          },
          audio:
            audioTrack && encodableAudio
              ? {
                  codec: encodableAudio,
                  quality: new mb.Quality({ bitrate: 96_000, bitrateMode: "variable" }),
                }
              : audioTrack
                ? { discard: true }
                : undefined,
        });

        if (!conversion.isValid) continue;

        conversion.onProgress = (progress) => {
          onProgress?.(Math.min(99, Math.max(8, Math.round(8 + progress * 91))));
        };

        await conversion.execute();
        const buffer = target.buffer;
        if (buffer && buffer.byteLength > 0) {
          onProgress?.(100);
          const outBlob = new Blob([buffer], { type: candidate.mime });
          const filename = watermarkedFilename(clip.author.username, clip.id, candidate.mime);
          triggerBlobDownload(outBlob, filename);
          return { watermarked: true, filename };
        }
      }

      // If no WebCodecs encoder succeeded, trigger direct blob save of source clip.
      triggerBlobDownload(sourceBlob, fallbackName);
      return { watermarked: false, filename: fallbackName };
    } finally {
      input.dispose();
    }
  } catch {
    triggerDirectFallback(downloadUrl, fallbackName);
    return { watermarked: false, filename: fallbackName };
  }
}
