import assert from "node:assert/strict";
import test from "node:test";
import { buildLikeSparkles, LARGE_BURST_SPARKLES, RAIL_BURST_SPARKLES } from "../lib/feed/like-burst.ts";

test("buildLikeSparkles returns deterministic radial particles across all quadrants", () => {
  const particles = buildLikeSparkles(8, 60);
  assert.equal(particles.length, 8);
  assert.ok(particles.some((p) => p.dx > 0 && p.dy > 0));
  assert.ok(particles.some((p) => p.dx < 0 && p.dy > 0));
  assert.ok(particles.some((p) => p.dx < 0 && p.dy < 0));
  assert.ok(particles.some((p) => p.dx > 0 && p.dy < 0));
  assert.ok(particles.some((p) => p.shape === "star"));
  assert.ok(particles.some((p) => p.shape === "dot"));
  assert.deepEqual(buildLikeSparkles(8, 60), particles);
});

test("preset burst exports stay within crisp radius limits", () => {
  for (const p of LARGE_BURST_SPARKLES) {
    assert.ok(Math.hypot(p.dx, p.dy) <= 70);
    assert.match(p.color, /^#[0-9a-f]{6}$/i);
  }
  for (const p of RAIL_BURST_SPARKLES) {
    assert.ok(Math.hypot(p.dx, p.dy) <= 32);
  }
});
