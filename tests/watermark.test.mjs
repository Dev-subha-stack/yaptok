import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanWatermarkHandle,
  computeWatermarkLayout,
  reflectCoordinate,
  watermarkedFilename,
} from "../lib/feed/watermark-rules.ts";

test("reflectCoordinate bounces cleanly inside span", () => {
  assert.equal(reflectCoordinate(0, 100), 0);
  assert.equal(reflectCoordinate(40, 100), 40);
  assert.equal(reflectCoordinate(130, 100), 70);
  assert.equal(reflectCoordinate(200, 100), 0);
  assert.equal(reflectCoordinate(225, 100), 25);
});

test("computeWatermarkLayout stays inside video boundaries and bounces over time", () => {
  const frames = [0, 0.5, 1.2, 2.7, 4.5, 8.1, 14.3].map((timeSeconds) =>
    computeWatermarkLayout({
      videoWidth: 720,
      videoHeight: 1280,
      timeSeconds,
      username: "sroy1_02",
    }),
  );

  for (const box of frames) {
    assert.ok(box.x >= 0 && box.x + box.width <= 720, `x out of bounds: ${box.x} + ${box.width}`);
    assert.ok(box.y >= 0 && box.y + box.height <= 1280, `y out of bounds: ${box.y} + ${box.height}`);
    assert.equal(box.handle, "@sroy1_02");
  }

  const distinctX = new Set(frames.map((f) => f.x));
  const distinctY = new Set(frames.map((f) => f.y));
  assert.ok(distinctX.size >= 4);
  assert.ok(distinctY.size >= 4);
});

test("cleanWatermarkHandle and watermarkedFilename sanitize safely", () => {
  assert.equal(cleanWatermarkHandle("@@creator!"), "@creator");
  assert.equal(cleanWatermarkHandle(""), "@yaptok");
  assert.equal(watermarkedFilename("sroy1_02", "12345678-abcd-ef01", "video/mp4"), "yaptok-sroy1_02-12345678.mp4");
  assert.equal(watermarkedFilename("sroy1_02", "12345678-abcd-ef01", "video/webm"), "yaptok-sroy1_02-12345678.webm");
});
