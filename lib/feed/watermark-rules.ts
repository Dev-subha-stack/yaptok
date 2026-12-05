// Pure watermark bounce physics and badge sizing rules.
// No DOM imports so `node --test` can verify layout and bounce math directly.

export type WatermarkBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  logoSize: number;
  padX: number;
  padY: number;
  handle: string;
};

/** Triangle-wave reflection within [0, span] for continuous edge-to-edge bouncing. */
export function reflectCoordinate(distance: number, span: number): number {
  if (!Number.isFinite(distance) || !Number.isFinite(span) || span <= 0) return 0;
  const period = span * 2;
  const wrapped = ((distance % period) + period) % period;
  return wrapped <= span ? wrapped : period - wrapped;
}

export function cleanWatermarkHandle(username: string): string {
  const clean = username.trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9_]/g, "");
  return clean ? `@${clean.slice(0, 24)}` : "@yaptok";
}

export function watermarkedFilename(username: string, clipId: string, mime = "video/mp4"): string {
  const safeUser = username.trim().replace(/^@+/, "").replace(/[^a-zA-Z0-9_-]/g, "") || "creator";
  const ext = mime.includes("webm") ? "webm" : "mp4";
  return `yaptok-${safeUser}-${clipId.slice(0, 8)}.${ext}`;
}

/**
 * Computes the bounding rectangle, typography metrics, and bouncing coordinates
 * for the YapTok logo + @username watermark at a given frame timestamp.
 */
export function computeWatermarkLayout(opts: {
  videoWidth: number;
  videoHeight: number;
  timeSeconds: number;
  username: string;
}): WatermarkBox {
  const vw = Math.max(160, Math.round(opts.videoWidth || 720));
  const vh = Math.max(160, Math.round(opts.videoHeight || 1280));
  const t = Number.isFinite(opts.timeSeconds) && opts.timeSeconds >= 0 ? opts.timeSeconds : 0;
  const handle = cleanWatermarkHandle(opts.username);

  const shortSide = Math.min(vw, vh);
  const fontSize = Math.max(13, Math.min(34, Math.round(shortSide * 0.032)));
  const brandSize = Math.round(fontSize * 0.92);
  const logoSize = Math.round(fontSize * 1.25);
  const padX = Math.round(fontSize * 0.6);
  const padY = Math.round(fontSize * 0.36);

  const brandWidth = "YapTok".length * brandSize * 0.58;
  const handleWidth = handle.length * fontSize * 0.58;
  const textBlockWidth = Math.max(brandWidth, handleWidth);
  const rawWidth = Math.round(padX * 2 + logoSize + fontSize * 0.45 + textBlockWidth);
  const width = Math.min(vw - 16, rawWidth);
  const height = Math.round(padY * 2 + brandSize * 1.1 + fontSize * 1.15 + fontSize * 0.15);

  const margin = Math.max(8, Math.round(shortSide * 0.025));
  const travelX = Math.max(0, vw - margin * 2 - width);
  const travelY = Math.max(0, vh - margin * 2 - height);

  // Non-commensurate speeds so the mark glides across all four walls smoothly.
  const vx = Math.max(48, vw * 0.23);
  const vy = Math.max(40, vh * 0.18);
  const startX = travelX * 0.14;
  const startY = travelY * 0.22;

  return {
    x: Math.round(margin + reflectCoordinate(startX + vx * t, travelX)),
    y: Math.round(margin + reflectCoordinate(startY + vy * t, travelY)),
    width,
    height,
    fontSize,
    logoSize,
    padX,
    padY,
    handle,
  };
}
