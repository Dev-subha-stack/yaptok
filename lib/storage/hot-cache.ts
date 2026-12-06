export const HOT_CACHE_MAX_BYTES = 24 * 1024 * 1024;
export const HOT_ENTRY_MAX_BYTES = 1100 * 1024;

type HotEntry = {
  mediaKey: string;
  buf: Uint8Array;
};

/**
 * Bounded LRU byte cache for hot media chunks and small assets so initial MP4
 * header probes, posters, avatars, and emojis serve directly from memory.
 */
export class HotChunkCache {
  private readonly maxBytes: number;
  private readonly maxEntryBytes: number;
  private readonly entries = new Map<string, HotEntry>();
  private totalBytes = 0;

  constructor(maxBytes = HOT_CACHE_MAX_BYTES, maxEntryBytes = HOT_ENTRY_MAX_BYTES) {
    this.maxBytes = maxBytes;
    this.maxEntryBytes = maxEntryBytes;
  }

  private slot(mediaKey: string, chunkIndex: number): string {
    return `${mediaKey}#${chunkIndex}`;
  }

  get(mediaKey: string, chunkIndex: number): Uint8Array | null {
    const id = this.slot(mediaKey, chunkIndex);
    const hit = this.entries.get(id);
    if (!hit) return null;
    this.entries.delete(id);
    this.entries.set(id, hit);
    return hit.buf;
  }

  set(mediaKey: string, chunkIndex: number, data: Uint8Array): boolean {
    if (data.byteLength === 0 || data.byteLength > this.maxEntryBytes || data.byteLength > this.maxBytes) {
      return false;
    }
    const id = this.slot(mediaKey, chunkIndex);
    const existing = this.entries.get(id);
    if (existing) {
      this.totalBytes -= existing.buf.byteLength;
      this.entries.delete(id);
    }

    while (this.totalBytes + data.byteLength > this.maxBytes) {
      const oldestKey = this.entries.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) this.totalBytes -= oldest.buf.byteLength;
    }

    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    this.entries.set(id, { mediaKey, buf: copy });
    this.totalBytes += copy.byteLength;
    return true;
  }

  invalidate(mediaKey: string): void {
    for (const [id, entry] of this.entries.entries()) {
      if (entry.mediaKey === mediaKey) {
        this.totalBytes -= entry.buf.byteLength;
        this.entries.delete(id);
      }
    }
  }

  stats(): { entries: number; bytes: number } {
    return { entries: this.entries.size, bytes: this.totalBytes };
  }
}
