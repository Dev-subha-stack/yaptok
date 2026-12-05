import assert from "node:assert/strict";
import test from "node:test";
import {
  AVATAR_HEIGHT_MAX,
  AVATAR_HEIGHT_MIN,
  AVATAR_ZOOM_MAX,
  AVATAR_ZOOM_MIN,
  DEFAULT_AVATAR_ADJUST,
  clampAvatarAdjust,
  computeAvatarDrawRect,
} from "./avatar-crop";

test("clampAvatarAdjust clamps zoom, heightScale, offsets, and backdrop", () => {
  const clamped = clampAvatarAdjust({
    zoom: 10,
    heightScale: 0.1,
    offsetX: -4,
    offsetY: 2.5,
    rotate: 270,
    bg: "invalid" as "blur",
  });
  assert.equal(clamped.zoom, AVATAR_ZOOM_MAX);
  assert.equal(clamped.heightScale, AVATAR_HEIGHT_MIN);
  assert.equal(clamped.offsetX, -1);
  assert.equal(clamped.offsetY, 1);
  assert.equal(clamped.rotate, -90);
  assert.equal(clamped.bg, "blur");

  const lowZoom = clampAvatarAdjust({ zoom: 0, heightScale: 5 });
  assert.equal(lowZoom.zoom, AVATAR_ZOOM_MIN);
  assert.equal(lowZoom.heightScale, AVATAR_HEIGHT_MAX);
});

test("computeAvatarDrawRect fits cover square and scales height independently", () => {
  const base = computeAvatarDrawRect({
    imgWidth: 1000,
    imgHeight: 500,
    canvasSize: 512,
    adjust: DEFAULT_AVATAR_ADJUST,
  });
  // Cover-fit on 2:1 landscape makes height = 512 and width = 1024
  assert.equal(Math.round(base.drawH), 512);
  assert.equal(Math.round(base.drawW), 1024);
  assert.equal(base.centerX, 256);
  assert.equal(base.centerY, 256);

  const shorter = computeAvatarDrawRect({
    imgWidth: 1000,
    imgHeight: 500,
    canvasSize: 512,
    adjust: { ...DEFAULT_AVATAR_ADJUST, heightScale: 0.75, offsetY: 0.5 },
  });
  assert.equal(Math.round(shorter.drawW), 1024);
  assert.equal(Math.round(shorter.drawH), 384);
  assert.equal(shorter.centerY, 256 + 128);
});

test("computeAvatarDrawRect accounts for 90 degree rotation", () => {
  const rot90 = computeAvatarDrawRect({
    imgWidth: 1000,
    imgHeight: 500,
    canvasSize: 500,
    adjust: { ...DEFAULT_AVATAR_ADJUST, rotate: 90 },
  });
  // Rotated 90 deg -> bounding box is 500 wide x 1000 tall, coverScale = 500 / 500 = 1
  assert.equal(Math.round(rot90.drawW), 1000);
  assert.equal(Math.round(rot90.drawH), 500);
  assert.ok(Math.abs(rot90.rad - Math.PI / 2) < 1e-6);
});
