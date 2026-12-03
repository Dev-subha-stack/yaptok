import assert from "node:assert/strict";
import { test } from "node:test";
import { clipDownloadUrl } from "../lib/feed/types.ts";
import {
  extractShortcodes,
  isAllowedGifUrl,
  isEmojiOnlyText,
  normalizeShortcode,
  parseRichSegments,
  shortcodeProblem,
} from "../lib/rich/tokens.ts";

test("custom emoji shortcodes normalize and validate safely", () => {
  assert.equal(normalizeShortcode(" :HyPe_1: "), "hype_1");
  assert.equal(shortcodeProblem("hype_1"), null);
  assert.equal(shortcodeProblem("a") !== null, true);
  assert.equal(shortcodeProblem("bad-code!") !== null, true);
});

test("GifSnap and local asset URL validation rejects untrusted hosts", () => {
  assert.equal(isAllowedGifUrl("https://media.gifsnap.com/abc/demo.gif"), true);
  assert.equal(isAllowedGifUrl("https://gifsnap.com/gifs/123.gif"), true);
  assert.equal(isAllowedGifUrl("/api/assets/emojis/u1/hype.gif"), true);
  assert.equal(isAllowedGifUrl("https://evil.example.com/payload.gif"), false);
  assert.equal(isAllowedGifUrl("javascript:alert(1)"), false);
});

test("rich text parser splits custom emojis, GifSnap embeds, and hashtags without raw HTML", () => {
  const dict = { hype: "/api/assets/emojis/u1/hype.png" };
  assert.deepEqual(extractShortcodes("lets go :HYPE: and :unknown:"), ["hype", "unknown"]);

  const segs = parseRichSegments("yo :hype: [gif:https://media.gifsnap.com/a.gif] #vibes", dict, { linkHashtags: true });
  assert.deepEqual(segs, [
    { kind: "text", text: "yo " },
    { kind: "emoji", shortcode: "hype", imageUrl: "/api/assets/emojis/u1/hype.png" },
    { kind: "text", text: " " },
    { kind: "gif", url: "https://media.gifsnap.com/a.gif" },
    { kind: "text", text: " " },
    { kind: "hashtag", tag: "vibes" },
  ]);

  assert.equal(isEmojiOnlyText(":hype: :hype:", dict), true);
  assert.equal(isEmojiOnlyText("hi :hype:", dict), false);
});

test("clipDownloadUrl returns download endpoint only for ready playable clips", () => {
  assert.equal(clipDownloadUrl({ id: "v1", status: "ready", hlsKey: "raw/v1/clip.mp4" }), "/api/videos/v1/download");
  assert.equal(clipDownloadUrl({ id: "v2", status: "processing", hlsKey: null }), null);
});
