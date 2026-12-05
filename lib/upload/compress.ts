"use client";

import {
  COMPRESS_PRESETS,
  compressedFilename,
  compressionSavings,
  computeTargetDimensions,
  type CompressPreset,
  type CompressPresetId,
} from "./compress-rules";

export type CompressResult = {
  file: File;
  compressed: boolean;
  keptOriginal: boolean;
  originalBytes: number;
  outputBytes: number;
  savedPercent: number;
  preset: CompressPresetId;
  note: string | null;
};

export class CompressionCancelled extends Error {
  constructor() {
    super("Compression cancelled");
  }
}

async function fallbackMediaRecorderCompress(
  file: File,
  preset: CompressPreset,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<File | null> {
  if (typeof document === "undefined" || typeof MediaRecorder === "undefined") return null;

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("decode_failed"));
    });

    if (signal?.aborted) throw new CompressionCancelled();

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const { width, height } = computeTargetDimensions(
      video.videoWidth || 720,
      video.videoHeight || 1280,
      preset.maxLongSide,
      preset.maxShortSide,
    );

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx || typeof canvas.captureStream !== "function") return null;

    const mimeCandidates = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm",
    ];
    const mime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) return null;

    const stream = canvas.captureStream(preset.maxFps);
    try {
      const cap = (video as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.();
      const audioTrack = cap?.getAudioTracks()[0];
      if (audioTrack) stream.addTrack(audioTrack);
    } catch {
      // Proceed video-only if audio stream capture is unavailable.
    }

    const recorder = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: preset.videoBps,
      audioBitsPerSecond: preset.audioBps,
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: mime.split(";")[0] }));
      recorder.onerror = () => reject(new Error("recorder_failed"));
    });

    let rafId = 0;
    const drawFrame = () => {
      if (signal?.aborted || video.ended || video.paused) return;
      ctx.drawImage(video, 0, 0, width, height);
      if (duration > 0) {
        onProgress?.(Math.min(99, Math.max(1, Math.round((video.currentTime / duration) * 100))));
      }
      rafId = requestAnimationFrame(drawFrame);
    };

    const onAbort = () => {
      cancelAnimationFrame(rafId);
      if (recorder.state !== "inactive") recorder.stop();
      video.pause();
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    recorder.start(250);
    await video.play();
    rafId = requestAnimationFrame(drawFrame);

    await new Promise<void>((resolve) => {
      video.onended = () => resolve();
      if (signal?.aborted) resolve();
    });

    cancelAnimationFrame(rafId);
    if (recorder.state !== "inactive") recorder.stop();
    const outBlob = await donePromise;
    if (signal?.aborted) throw new CompressionCancelled();

    const baseMime = outBlob.type || "video/webm";
    return new File([outBlob], compressedFilename(file.name, baseMime), { type: baseMime });
  } catch (err) {
    if (err instanceof CompressionCancelled) throw err;
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

/**
 * Compresses a video client-side using WebCodecs via mediabunny (with a safe
 * MediaRecorder fallback) and keeps the original if the compressed result is not smaller.
 */
export async function compressVideoFile(
  originalFile: File,
  presetId: CompressPresetId,
  options?: {
    onProgress?: (percent: number) => void;
    signal?: AbortSignal;
  },
): Promise<CompressResult> {
  const originalBytes = originalFile.size;
  if (presetId === "original") {
    return {
      file: originalFile,
      compressed: false,
      keptOriginal: true,
      originalBytes,
      outputBytes: originalBytes,
      savedPercent: 0,
      preset: presetId,
      note: null,
    };
  }

  const preset = COMPRESS_PRESETS[presetId];
  const { onProgress, signal } = options ?? {};

  if (signal?.aborted) throw new CompressionCancelled();

  try {
    const mb = await import("mediabunny");
    const input = new mb.Input({
      formats: mb.ALL_FORMATS,
      source: new mb.BlobSource(originalFile),
    });

    let activeConversion: Awaited<ReturnType<typeof mb.Conversion.init>> | null = null;
    const onAbort = () => {
      if (activeConversion) {
        void activeConversion.cancel().catch(() => undefined);
      }
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    try {
      const videoTrack = await input.getPrimaryVideoTrack();
      if (!videoTrack) {
        throw new Error("no_video_track");
      }

      const srcW = (await videoTrack.getDisplayWidth().catch(() => 0)) || (await videoTrack.getCodedWidth().catch(() => 0)) || 720;
      const srcH = (await videoTrack.getDisplayHeight().catch(() => 0)) || (await videoTrack.getCodedHeight().catch(() => 0)) || 1280;
      const dims = computeTargetDimensions(srcW, srcH, preset.maxLongSide, preset.maxShortSide);

      const audioTrack = await input.getPrimaryAudioTrack();
      const sourceBps =
        (await videoTrack.getAverageBitrate().catch(() => null)) ??
        (await videoTrack.getBitrate().catch(() => null));
      const targetVideoBps =
        typeof sourceBps === "number" && Number.isFinite(sourceBps) && sourceBps > 0
          ? Math.min(preset.videoBps, Math.max(450_000, Math.round(sourceBps * 0.8)))
          : preset.videoBps;

      // Try fast-start MP4 (H.264 + AAC) first, then WebM (VP9/VP8 + Opus) if WebCodecs lacks AVC/AAC.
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

      let producedFile: File | null = null;

      for (const candidate of formatCandidates) {
        if (signal?.aborted) throw new CompressionCancelled();
        const encodableVideo = await mb.getFirstEncodableVideoCodec([...candidate.videoCodecs], {
          width: dims.width,
          height: dims.height,
          bitrate: targetVideoBps,
        });
        if (!encodableVideo) continue;

        const encodableAudio = audioTrack
          ? await mb.getFirstEncodableAudioCodec([...candidate.audioCodecs], {
              bitrate: preset.audioBps,
            })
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
          copy: false,
          video: {
            width: dims.width,
            height: dims.height,
            fit: "contain",
            frameRate: preset.maxFps,
            codec: encodableVideo,
            quality: new mb.Quality({ bitrate: targetVideoBps, bitrateMode: "variable" }),
            forceTranscode: true,
          },
          audio:
            audioTrack && encodableAudio
              ? {
                  codec: encodableAudio,
                  quality: new mb.Quality({ bitrate: preset.audioBps, bitrateMode: "variable" }),
                  forceTranscode: true,
                }
              : audioTrack
                ? { discard: true }
                : undefined,
        });

        if (!conversion.isValid) continue;

        activeConversion = conversion;
        conversion.onProgress = (progress) => {
          onProgress?.(Math.min(99, Math.max(1, Math.round(progress * 100))));
        };

        await conversion.execute();
        if (signal?.aborted) throw new CompressionCancelled();

        const buffer = target.buffer;
        if (buffer && buffer.byteLength > 0) {
          const outBlob = new Blob([buffer], { type: candidate.mime });
          producedFile = new File([outBlob], compressedFilename(originalFile.name, candidate.mime), {
            type: candidate.mime,
          });
          break;
        }
      }

      if (!producedFile) {
        producedFile = await fallbackMediaRecorderCompress(originalFile, preset, onProgress, signal);
      }

      if (!producedFile) {
        return {
          file: originalFile,
          compressed: false,
          keptOriginal: true,
          originalBytes,
          outputBytes: originalBytes,
          savedPercent: 0,
          preset: presetId,
          note: "This browser cannot transcode this clip, so the original file will upload directly.",
        };
      }

      const savings = compressionSavings(originalBytes, producedFile.size);
      if (!savings.smaller) {
        return {
          file: originalFile,
          compressed: false,
          keptOriginal: true,
          originalBytes,
          outputBytes: originalBytes,
          savedPercent: 0,
          preset: presetId,
          note: "Original file was already smaller than the re-encoded output.",
        };
      }

      onProgress?.(100);
      return {
        file: producedFile,
        compressed: true,
        keptOriginal: false,
        originalBytes,
        outputBytes: producedFile.size,
        savedPercent: savings.savedPercent,
        preset: presetId,
        note: null,
      };
    } catch (err) {
      if (err instanceof CompressionCancelled || err instanceof mb.ConversionCanceledError || signal?.aborted) {
        throw new CompressionCancelled();
      }
      throw err;
    } finally {
      signal?.removeEventListener("abort", onAbort);
      input.dispose();
    }
  } catch (err) {
    if (err instanceof CompressionCancelled || signal?.aborted) {
      throw new CompressionCancelled();
    }
    const fallbackFile = await fallbackMediaRecorderCompress(originalFile, preset, onProgress, signal).catch(() => null);
    if (fallbackFile) {
      const savings = compressionSavings(originalBytes, fallbackFile.size);
      if (savings.smaller) {
        onProgress?.(100);
        return {
          file: fallbackFile,
          compressed: true,
          keptOriginal: false,
          originalBytes,
          outputBytes: fallbackFile.size,
          savedPercent: savings.savedPercent,
          preset: presetId,
          note: null,
        };
      }
    }
    return {
      file: originalFile,
      compressed: false,
      keptOriginal: true,
      originalBytes,
      outputBytes: originalBytes,
      savedPercent: 0,
      preset: presetId,
      note: "Skipped compression and kept your original clip.",
    };
  }
}

/**
 * Captures a lightweight WebP/JPEG cover image at `coverAtSeconds` so profile grids
 * and feeds show instant thumbnails without streaming the video file.
 */
export async function extractPosterThumbnail(videoFile: File, coverAtSeconds = 0.4): Promise<File | null> {
  if (typeof document === "undefined") return null;
  const url = URL.createObjectURL(videoFile);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("timeout")), 5000);
      video.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timer);
        reject(new Error("load_error"));
      };
    });

    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
    const seekTime = Math.min(Math.max(0, coverAtSeconds), Math.max(0.05, dur - 0.05));

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 2500);
      video.onseeked = () => {
        clearTimeout(timer);
        resolve();
      };
      try {
        video.currentTime = seekTime;
      } catch {
        clearTimeout(timer);
        resolve();
      }
    });

    const vw = video.videoWidth || 540;
    const vh = video.videoHeight || 960;
    const scale = Math.min(1, 540 / Math.max(vw, vh));
    const cw = Math.max(2, Math.round(vw * scale));
    const ch = Math.max(2, Math.round(vh * scale));

    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, cw, ch);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (b) => {
          if (b) return resolve(b);
          canvas.toBlob((jpg) => resolve(jpg), "image/jpeg", 0.84);
        },
        "image/webp",
        0.82,
      );
    });
    if (!blob || blob.size === 0) return null;
    const ext = blob.type === "image/jpeg" ? "jpg" : "webp";
    return new File([blob], `poster.${ext}`, { type: blob.type || "image/webp" });
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
