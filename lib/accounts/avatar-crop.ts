export type AvatarBackdrop = "blur" | "dark" | "light";

export type AvatarAdjustState = {
  zoom: number;
  heightScale: number;
  offsetX: number;
  offsetY: number;
  rotate: number;
  bg: AvatarBackdrop;
};

export const AVATAR_ZOOM_MIN = 0.5;
export const AVATAR_ZOOM_MAX = 3;
export const AVATAR_HEIGHT_MIN = 0.5;
export const AVATAR_HEIGHT_MAX = 1.6;
export const AVATAR_OFFSET_MAX = 1;
export const AVATAR_ROTATE_MIN = -180;
export const AVATAR_ROTATE_MAX = 180;

export const DEFAULT_AVATAR_ADJUST: AvatarAdjustState = {
  zoom: 1,
  heightScale: 1,
  offsetX: 0,
  offsetY: 0,
  rotate: 0,
  bg: "blur",
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function normalizeRotateDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let r = ((deg + 180) % 360 + 360) % 360 - 180;
  if (r === -180 && deg > 0) r = 180;
  return Math.round(r);
}

export function clampAvatarAdjust(raw: Partial<AvatarAdjustState>): AvatarAdjustState {
  const bg: AvatarBackdrop =
    raw.bg === "dark" || raw.bg === "light" || raw.bg === "blur" ? raw.bg : "blur";
  return {
    zoom: clamp(typeof raw.zoom === "number" ? raw.zoom : DEFAULT_AVATAR_ADJUST.zoom, AVATAR_ZOOM_MIN, AVATAR_ZOOM_MAX),
    heightScale: clamp(
      typeof raw.heightScale === "number" ? raw.heightScale : DEFAULT_AVATAR_ADJUST.heightScale,
      AVATAR_HEIGHT_MIN,
      AVATAR_HEIGHT_MAX,
    ),
    offsetX: clamp(typeof raw.offsetX === "number" ? raw.offsetX : 0, -AVATAR_OFFSET_MAX, AVATAR_OFFSET_MAX),
    offsetY: clamp(typeof raw.offsetY === "number" ? raw.offsetY : 0, -AVATAR_OFFSET_MAX, AVATAR_OFFSET_MAX),
    rotate: clamp(
      typeof raw.rotate === "number" ? normalizeRotateDeg(raw.rotate) : 0,
      AVATAR_ROTATE_MIN,
      AVATAR_ROTATE_MAX,
    ),
    bg,
  };
}

export type AvatarDrawRect = {
  drawW: number;
  drawH: number;
  centerX: number;
  centerY: number;
  rad: number;
};

/**
 * Computes exact draw dimensions and center coordinates for rendering an
 * adjusted profile picture into a square output canvas of `canvasSize`.
 */
export function computeAvatarDrawRect(params: {
  imgWidth: number;
  imgHeight: number;
  canvasSize: number;
  adjust: AvatarAdjustState;
}): AvatarDrawRect {
  const { imgWidth, imgHeight, canvasSize, adjust } = params;
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const safeSize = Math.max(1, canvasSize);
  const clean = clampAvatarAdjust(adjust);

  const rad = (clean.rotate * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rotatedW = safeW * cos + safeH * sin;
  const rotatedH = safeW * sin + safeH * cos;

  // Base cover scale fills the square canvas cleanly before applying zoom & heightScale.
  const coverScale = Math.max(safeSize / rotatedW, safeSize / rotatedH);
  const drawW = safeW * coverScale * clean.zoom;
  const drawH = safeH * coverScale * clean.zoom * clean.heightScale;

  // Offset range scales with half the canvas so +/-1 shifts smoothly across the frame.
  const maxShift = safeSize * 0.5;
  const centerX = safeSize * 0.5 + clean.offsetX * maxShift;
  const centerY = safeSize * 0.5 + clean.offsetY * maxShift;

  return {
    drawW,
    drawH,
    centerX,
    centerY,
    rad,
  };
}
