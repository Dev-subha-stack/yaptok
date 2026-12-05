import assert from "node:assert/strict";
import test from "node:test";
import {
  clampThemeBlur,
  clampThemeOverlay,
  contrastTextForHex,
  isSafeThemeImageUrl,
  sanitizeChatTheme,
} from "../lib/social/chat-theme.ts";

test("isSafeThemeImageUrl allows internal theme asset paths only", () => {
  assert.equal(isSafeThemeImageUrl("/api/assets/themes/11111111-1111-1111-1111-111111111111/photo.webp"), true);
  assert.equal(isSafeThemeImageUrl("https://evil.example/pic.png"), false);
  assert.equal(isSafeThemeImageUrl("/api/assets/themes/../secret/pic.png"), false);
  assert.equal(isSafeThemeImageUrl("javascript:alert(1)"), false);
  assert.equal(isSafeThemeImageUrl(""), false);
});

test("clampThemeOverlay and clampThemeBlur stay within safe UI ranges", () => {
  assert.equal(clampThemeOverlay(0.05), 0.2);
  assert.equal(clampThemeOverlay(0.99), 0.85);
  assert.equal(clampThemeOverlay("bad"), 0.48);
  assert.equal(clampThemeBlur(-5), 0);
  assert.equal(clampThemeBlur(24), 16);
  assert.equal(clampThemeBlur(6.4), 6);
});

test("sanitizeChatTheme preserves valid photo wallpaper and strips unsafe URLs", () => {
  const safe = sanitizeChatTheme({
    id: "custom",
    name: "Sunset beach",
    bgFrom: "#112233",
    bgTo: "#050608",
    myBubble: "#ffffff",
    theirBubble: "#111111",
    accent: "#ff3b7f",
    pattern: "glow",
    bgImage: "/api/assets/themes/11111111-1111-1111-1111-111111111111/wall.jpg",
    bgOverlay: 0.65,
    bgBlur: 4,
  });
  assert.ok(safe);
  assert.equal(safe.bgImage, "/api/assets/themes/11111111-1111-1111-1111-111111111111/wall.jpg");
  assert.equal(safe.bgOverlay, 0.65);
  assert.equal(safe.bgBlur, 4);
  assert.equal(safe.myText, contrastTextForHex("#ffffff"));
  assert.equal(safe.theirText, contrastTextForHex("#111111"));

  const stripped = sanitizeChatTheme({
    id: "custom",
    bgImage: "https://external.example/track.png",
  });
  assert.ok(stripped);
  assert.equal(stripped.bgImage, undefined);
});
