export type SparkleParticle = {
  id: number;
  angleDeg: number;
  dx: number;
  dy: number;
  size: number;
  delayMs: number;
  color: string;
  shape: "star" | "dot";
};

export const LIKE_SPARKLE_COLORS = [
  "#ff1e56",
  "#ff4d8d",
  "#ff758c",
  "#fda4af",
  "#ffd166",
] as const;

/**
 * Generates deterministic radial sparkle particles for heart-like bursts so
 * double-tap and rail button animations render identically without random jitter.
 */
export function buildLikeSparkles(count = 8, radiusPx = 56): SparkleParticle[] {
  const safeCount = Math.max(4, Math.min(16, Math.floor(count)));
  const particles: SparkleParticle[] = [];
  for (let i = 0; i < safeCount; i++) {
    const angleDeg = Math.round((360 / safeCount) * i + (i % 2 === 0 ? -8 : 10));
    const rad = (angleDeg * Math.PI) / 180;
    const reach = i % 2 === 0 ? radiusPx : Math.round(radiusPx * 0.78);
    particles.push({
      id: i,
      angleDeg,
      dx: Math.round(Math.cos(rad) * reach * 10) / 10,
      dy: Math.round(Math.sin(rad) * reach * 10) / 10,
      size: i % 2 === 0 ? Math.max(5, Math.round(radiusPx * 0.17)) : Math.max(4, Math.round(radiusPx * 0.12)),
      delayMs: (i % 3) * 35,
      color: LIKE_SPARKLE_COLORS[i % LIKE_SPARKLE_COLORS.length],
      shape: i % 2 === 0 ? "star" : "dot",
    });
  }
  return particles;
}

export const LARGE_BURST_SPARKLES = buildLikeSparkles(8, 66);
export const RAIL_BURST_SPARKLES = buildLikeSparkles(8, 30);
