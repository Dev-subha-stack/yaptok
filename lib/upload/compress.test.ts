import assert from "node:assert/strict";
import test from "node:test";
import {
  COMPRESS_PRESETS,
  compressedFilename,
  compressionSavings,
  computeTargetDimensions,
} from "./compress-rules";

test("computeTargetDimensions preserves aspect ratio and even pixel counts without upscaling", () => {
  const portrait4k = computeTargetDimensions(2160, 3840, 1280, 720);
  assert.equal(portrait4k.width, 720);
  assert.equal(portrait4k.height, 1280);
  assert.equal(portrait4k.downscaled, true);

  const landscape1080 = computeTargetDimensions(1920, 1080, 1280, 720);
  assert.equal(landscape1080.width, 1280);
  assert.equal(landscape1080.height, 720);
  assert.equal(landscape1080.downscaled, true);

  const smallClip = computeTargetDimensions(481, 853, 1280, 720);
  assert.equal(smallClip.width % 2, 0);
  assert.equal(smallClip.height % 2, 0);
  assert.equal(smallClip.width, 480);
  assert.equal(smallClip.height, 852);
});

test("compressionSavings computes exact reduction and rejects bloated output", () => {
  const shrunk = compressionSavings(10_000_000, 2_500_000);
  assert.equal(shrunk.smaller, true);
  assert.equal(shrunk.savedBytes, 7_500_000);
  assert.equal(shrunk.savedPercent, 75);

  const bloated = compressionSavings(1_000_000, 1_200_000);
  assert.equal(bloated.smaller, false);
  assert.equal(bloated.savedPercent, 0);
});

test("compressedFilename maps extensions properly", () => {
  assert.equal(compressedFilename("my clip.mov", "video/mp4"), "my clip.compressed.mp4");
  assert.equal(compressedFilename("demo", "video/webm"), "demo.compressed.webm");
  assert.equal(COMPRESS_PRESETS.balanced.maxShortSide, 720);
});
