export type CompressPresetId = "compact" | "balanced" | "high" | "original";

export type CompressPreset = {
  id: CompressPresetId;
  label: string;
  shortLabel: string;
  description: string;
  maxLongSide: number;
  maxShortSide: number;
  maxFps: number;
  videoBps: number;
  audioBps: number;
};

export const COMPRESS_PRESETS: Record<CompressPresetId, CompressPreset> = {
  compact: {
    id: "compact",
    label: "Compact (540p)",
    shortLabel: "540p",
    description: "Smallest file size for fast uploads",
    maxLongSide: 960,
    maxShortSide: 540,
    maxFps: 30,
    videoBps: 1_100_000,
    audioBps: 64_000,
  },
  balanced: {
    id: "balanced",
    label: "Balanced (720p)",
    shortLabel: "720p",
    description: "Recommended mix of sharp video and fast upload",
    maxLongSide: 1280,
    maxShortSide: 720,
    maxFps: 30,
    videoBps: 2_000_000,
    audioBps: 96_000,
  },
  high: {
    id: "high",
    label: "High (1080p)",
    shortLabel: "1080p",
    description: "Full HD detail with smart compression",
    maxLongSide: 1920,
    maxShortSide: 1080,
    maxFps: 30,
    videoBps: 4_000_000,
    audioBps: 128_000,
  },
  original: {
    id: "original",
    label: "Original",
    shortLabel: "Orig",
    description: "Upload the original file without compressing",
    maxLongSide: 3840,
    maxShortSide: 2160,
    maxFps: 60,
    videoBps: 0,
    audioBps: 0,
  },
};

export const COMPRESS_PRESET_ORDER: CompressPresetId[] = ["compact", "balanced", "high", "original"];

function toEven(value: number): number {
  const rounded = Math.round(value);
  const even = rounded - (rounded % 2);
  return Math.max(2, even);
}

/**
 * Computes orientation-aware even output dimensions without upscaling the source.
 */
export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxLongSide: number,
  maxShortSide: number,
): { width: number; height: number; downscaled: boolean } {
  const safeW = Math.max(2, Math.round(srcWidth));
  const safeH = Math.max(2, Math.round(srcHeight));
  const portrait = safeH > safeW;
  const maxW = portrait ? maxShortSide : maxLongSide;
  const maxH = portrait ? maxLongSide : maxShortSide;

  const scale = Math.min(1, maxW / safeW, maxH / safeH);
  const width = toEven(safeW * scale);
  const height = toEven(safeH * scale);
  return {
    width,
    height,
    downscaled: width < safeW || height < safeH,
  };
}

export function compressionSavings(originalBytes: number, outputBytes: number): {
  savedBytes: number;
  savedPercent: number;
  smaller: boolean;
} {
  if (originalBytes <= 0 || outputBytes <= 0 || outputBytes >= originalBytes) {
    return { savedBytes: 0, savedPercent: 0, smaller: false };
  }
  const savedBytes = originalBytes - outputBytes;
  const savedPercent = Math.max(1, Math.round((savedBytes / originalBytes) * 100));
  return { savedBytes, savedPercent, smaller: true };
}

export function compressedFilename(originalName: string, mime: string): string {
  const base = originalName.replace(/\.[^/.]+$/, "") || "clip";
  const ext = mime.includes("webm") ? "webm" : "mp4";
  return `${base}.compressed.${ext}`;
}
