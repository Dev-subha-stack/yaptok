import assert from "node:assert/strict";
import { test } from "node:test";
import { HotChunkCache } from "../lib/storage/hot-cache.ts";

test("HotChunkCache stores, clones, and hits cached chunks", () => {
  const cache = new HotChunkCache(1024, 512);
  const src = new Uint8Array([1, 2, 3, 4]);
  assert.equal(cache.set("clips/a.mp4", 0, src), true);
  src[0] = 99; // external mutation must not corrupt cached copy

  const hit = cache.get("clips/a.mp4", 0);
  assert.ok(hit);
  assert.deepEqual([...hit], [1, 2, 3, 4]);
  assert.deepEqual(cache.stats(), { entries: 1, bytes: 4 });
});

test("HotChunkCache evicts least-recently-used entry when byte budget fills", () => {
  const cache = new HotChunkCache(10, 8);
  assert.equal(cache.set("k1", 0, new Uint8Array(6)), true);
  assert.equal(cache.set("k2", 0, new Uint8Array(4)), true);
  // Touch k1 so k2 becomes least-recently-used.
  assert.ok(cache.get("k1", 0));

  // Adding 4 bytes evicts k2 instead of k1.
  assert.equal(cache.set("k3", 0, new Uint8Array(4)), true);
  assert.ok(cache.get("k1", 0));
  assert.equal(cache.get("k2", 0), null);
  assert.ok(cache.get("k3", 0));
  assert.equal(cache.stats().bytes, 10);
});

test("HotChunkCache rejects oversized or empty entries and invalidates by key", () => {
  const cache = new HotChunkCache(1024, 16);
  assert.equal(cache.set("empty", 0, new Uint8Array(0)), false);
  assert.equal(cache.set("too-big", 0, new Uint8Array(32)), false);

  cache.set("clip/x.mp4", 0, new Uint8Array([7, 8]));
  cache.set("clip/x.mp4", 1, new Uint8Array([9, 10]));
  cache.set("clip/y.mp4", 0, new Uint8Array([1]));
  cache.invalidate("clip/x.mp4");

  assert.equal(cache.get("clip/x.mp4", 0), null);
  assert.equal(cache.get("clip/x.mp4", 1), null);
  assert.ok(cache.get("clip/y.mp4", 0));
  assert.deepEqual(cache.stats(), { entries: 1, bytes: 1 });
});
