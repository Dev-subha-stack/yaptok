import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import { deleteLocalAsset, localMediaFileExists, localMediaRootExists, serveLocalAsset, serveLocalMediaFile } from "@/lib/storage/local";
import { HotChunkCache } from "@/lib/storage/hot-cache";
import type { UploadStorage } from "@/lib/upload/handlers";
import { db } from "@/src/db/index.ts";
import { mediaChunks, mediaObjects, mediaUploadParts } from "@/src/db/schema.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHUNK_SIZE = 1024 * 1024; // 1 MB per PostgreSQL bytea chunk
const DB_PART_SIZE = 4 * 1024 * 1024; // 4 MB per HTTP upload part to avoid proxy body limits
const MEDIA_META_TTL_MS = 300_000;
const LOCAL_ROOT_TTL_MS = 60_000;

type MediaObjectMeta = {
  mime: string;
  size: number;
  etag: string;
  expiresAt: number;
};

const mediaMetaCache = new Map<string, MediaObjectMeta>();
const existingKeyCache = new Map<string, { exists: boolean; expiresAt: number }>();
const hotChunkCache = new HotChunkCache();
let cachedLocalRoot: { exists: boolean; expiresAt: number } | null = null;

async function cachedLocalMediaRootExists(): Promise<boolean> {
  const now = Date.now();
  if (cachedLocalRoot && cachedLocalRoot.expiresAt > now) {
    return cachedLocalRoot.exists;
  }
  const exists = await localMediaRootExists();
  cachedLocalRoot = { exists, expiresAt: now + LOCAL_ROOT_TTL_MS };
  return exists;
}

function invalidateMediaMeta(key: string) {
  const clean = key.replace(/^\/+/, "");
  mediaMetaCache.delete(clean);
  existingKeyCache.delete(clean);
  hotChunkCache.invalidate(clean);
}

async function getMediaObjectMeta(clean: string): Promise<MediaObjectMeta | null> {
  const cached = mediaMetaCache.get(clean);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached;
  }
  const [obj] = await db
    .select({
      mime: mediaObjects.mime,
      size: mediaObjects.size,
      createdAt: mediaObjects.createdAt,
    })
    .from(mediaObjects)
    .where(eq(mediaObjects.key, clean))
    .limit(1);
  if (!obj) return null;
  const size = Number(obj.size);
  const mime = obj.mime || guessMime(clean);
  const createdMs = obj.createdAt instanceof Date ? obj.createdAt.getTime() : 0;
  const entry: MediaObjectMeta = {
    mime,
    size,
    etag: `"${size}-${createdMs}"`,
    expiresAt: now + MEDIA_META_TTL_MS,
  };
  if (size > 0) {
    if (mediaMetaCache.size >= 500) {
      const oldest = mediaMetaCache.keys().next().value;
      if (oldest) mediaMetaCache.delete(oldest);
    }
    mediaMetaCache.set(clean, entry);
  }
  return entry;
}

const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  m4s: "video/iso.segment",
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  vtt: "text/vtt; charset=utf-8",
  m3u8: "application/vnd.apple.mpegurl",
};

function cleanKey(key: string): string {
  const clean = key.replace(/^\/+/, "");
  if (!clean || clean.includes("\0") || clean.split("/").some((seg) => seg === "..")) {
    throw new Error("invalid media key");
  }
  return clean;
}

function guessMime(key: string): string {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function parseRange(header: string | null, total: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";

  let start = 0;
  let end = total - 1;
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    start = Math.max(0, total - suffix);
  } else {
    start = Number(rawStart);
    if (rawEnd) end = Math.min(total - 1, Number(rawEnd));
  }
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= total || start > end) {
    return "invalid";
  }
  return { start, end };
}

function streamRangeFromDb(key: string, start: number, end: number): ReadableStream<Uint8Array> {
  let nextOffset = start;
  let cancelled = false;
  let firstPull = true;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (cancelled || nextOffset > end) {
        controller.close();
        return;
      }

      if (nextOffset === 0) {
        const cachedChunk0 = hotChunkCache.get(key, 0);
        if (cachedChunk0 && cachedChunk0.byteLength > 0) {
          const sliceEnd = Math.min(cachedChunk0.byteLength, end + 1);
          controller.enqueue(cachedChunk0.subarray(0, sliceEnd));
          nextOffset = sliceEnd;
          firstPull = false;
          if (nextOffset > end) {
            controller.close();
          }
          return;
        }
      }

      const prevOffset = nextOffset;
      const chunkLimit = firstPull ? 1 : 4;
      firstPull = false;
      const rows = await db
        .select({
          chunkIndex: mediaChunks.chunkIndex,
          byteStart: mediaChunks.byteStart,
          byteEnd: mediaChunks.byteEnd,
          data: mediaChunks.data,
        })
        .from(mediaChunks)
        .where(and(eq(mediaChunks.key, key), gte(mediaChunks.byteEnd, nextOffset), lte(mediaChunks.byteStart, end)))
        .orderBy(asc(mediaChunks.chunkIndex))
        .limit(chunkLimit);

      if (cancelled) return;
      if (rows.length === 0) {
        controller.close();
        return;
      }

      for (const row of rows) {
        if (cancelled) return;
        const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
        if (row.chunkIndex === 0 && row.byteStart === 0) {
          hotChunkCache.set(key, 0, buf);
        }
        const sliceStart = Math.max(0, nextOffset - row.byteStart);
        const sliceEnd = Math.min(buf.length, end - row.byteStart + 1);
        if (sliceEnd > sliceStart) {
          controller.enqueue(new Uint8Array(buf.subarray(sliceStart, sliceEnd)));
          nextOffset = row.byteStart + sliceEnd;
        }
        if (nextOffset > end) break;
      }

      if (nextOffset === prevOffset) {
        controller.error(new Error("Missing media chunk"));
        return;
      }
      if (nextOffset > end) {
        controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });
}

/**
 * Persistent Cloud SQL PostgreSQL media storage used automatically when
 * external R2 credentials are not configured. Survives container rebuilds
 * and app publishes while supporting multipart uploads and HTTP 206 streaming.
 */
export function createDbUploadStorage(): UploadStorage {
  return {
    partSize: DB_PART_SIZE,
    async createMultipart(_key, mime) {
      const uploadId = randomUUID();
      await db.insert(mediaUploadParts).values({
        uploadId,
        partNumber: 0,
        chunkIndex: 0,
        etag: mime || "video/mp4",
        data: Buffer.alloc(0),
      });
      return uploadId;
    },

    async presignPart(key, uploadId, partNumber) {
      const videoId = key.split("/")[2] ?? "";
      return `/api/upload/part?videoId=${encodeURIComponent(videoId)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`;
    },

    async uploadPart(_key, uploadId, partNumber, body) {
      if (!UUID_RE.test(uploadId)) throw new Error("invalid upload id");
      if (!Number.isInteger(partNumber) || partNumber < 1) throw new Error("invalid part number");
      const normalizedId = uploadId.toLowerCase();
      const buf = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
      const hash = createHash("sha256").update(buf).digest("hex").slice(0, 16);
      const etag = `"${hash}-${buf.byteLength}"`;

      await db.transaction(async (tx) => {
        await tx
          .delete(mediaUploadParts)
          .where(and(eq(mediaUploadParts.uploadId, normalizedId), eq(mediaUploadParts.partNumber, partNumber)));

        let idx = 0;
        for (let offset = 0; offset < buf.byteLength; offset += CHUNK_SIZE) {
          const slice = buf.subarray(offset, Math.min(offset + CHUNK_SIZE, buf.byteLength));
          await tx.insert(mediaUploadParts).values({
            uploadId: normalizedId,
            partNumber,
            chunkIndex: idx,
            etag,
            data: slice,
          });
          idx += 1;
        }
      });

      return etag;
    },

    async completeMultipart(key, uploadId, parts) {
      const clean = cleanKey(key);
      if (!UUID_RE.test(uploadId)) throw new Error("invalid upload id");
      const normalizedId = uploadId.toLowerCase();
      const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);

      const [metaRow] = await db
        .select({ etag: mediaUploadParts.etag })
        .from(mediaUploadParts)
        .where(
          and(
            eq(mediaUploadParts.uploadId, normalizedId),
            eq(mediaUploadParts.partNumber, 0),
            eq(mediaUploadParts.chunkIndex, 0),
          ),
        )
        .limit(1);
      const mime = metaRow?.etag || guessMime(clean);

      await db.transaction(async (tx) => {
        await tx.delete(mediaObjects).where(eq(mediaObjects.key, clean));
        await tx.insert(mediaObjects).values({ key: clean, mime, size: 0 });

        let carry: Buffer = Buffer.alloc(0);
        let outIndex = 0;
        let offset = 0;

        for (const part of ordered) {
          const rows = await tx
            .select({ data: mediaUploadParts.data })
            .from(mediaUploadParts)
            .where(and(eq(mediaUploadParts.uploadId, normalizedId), eq(mediaUploadParts.partNumber, part.partNumber)))
            .orderBy(asc(mediaUploadParts.chunkIndex));

          if (rows.length === 0) {
            throw new Error(`Missing uploaded part ${part.partNumber}`);
          }

          for (const row of rows) {
            const partBuf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
            let combined: Buffer = carry.length > 0 ? Buffer.concat([carry, partBuf]) : partBuf;

            while (combined.length >= CHUNK_SIZE) {
              const slice = combined.subarray(0, CHUNK_SIZE);
              await tx.insert(mediaChunks).values({
                key: clean,
                chunkIndex: outIndex,
                byteStart: offset,
                byteEnd: offset + slice.length - 1,
                data: slice,
              });
              outIndex += 1;
              offset += slice.length;
              combined = combined.subarray(CHUNK_SIZE);
            }
            carry = combined;
          }
        }

        if (carry.length > 0) {
          await tx.insert(mediaChunks).values({
            key: clean,
            chunkIndex: outIndex,
            byteStart: offset,
            byteEnd: offset + carry.length - 1,
            data: carry,
          });
          offset += carry.length;
        }

        await tx.update(mediaObjects).set({ size: offset }).where(eq(mediaObjects.key, clean));
        await tx.delete(mediaUploadParts).where(eq(mediaUploadParts.uploadId, normalizedId));
      });
      invalidateMediaMeta(clean);
    },

    async abortMultipart(_key, uploadId) {
      if (!UUID_RE.test(uploadId)) return;
      await db.delete(mediaUploadParts).where(eq(mediaUploadParts.uploadId, uploadId.toLowerCase()));
    },

    async objectSize(key) {
      let clean: string;
      try {
        clean = cleanKey(key);
      } catch {
        return null;
      }
      const [row] = await db.select({ size: mediaObjects.size }).from(mediaObjects).where(eq(mediaObjects.key, clean)).limit(1);
      return row ? Number(row.size) : null;
    },
  };
}

export async function saveDbAsset(key: string, body: Buffer, mime: string): Promise<void> {
  const clean = cleanKey(key);
  const resolvedMime = mime || guessMime(clean);
  await db.transaction(async (tx) => {
    await tx.delete(mediaObjects).where(eq(mediaObjects.key, clean));
    await tx.insert(mediaObjects).values({
      key: clean,
      mime: resolvedMime,
      size: body.byteLength,
    });
    let idx = 0;
    for (let offset = 0; offset < body.byteLength; offset += CHUNK_SIZE) {
      const slice = body.subarray(offset, Math.min(offset + CHUNK_SIZE, body.byteLength));
      await tx.insert(mediaChunks).values({
        key: clean,
        chunkIndex: idx,
        byteStart: offset,
        byteEnd: offset + slice.byteLength - 1,
        data: slice,
      });
      idx += 1;
    }
  });
  invalidateMediaMeta(clean);
}

export async function deleteDbAsset(key: string): Promise<void> {
  try {
    const clean = cleanKey(key);
    invalidateMediaMeta(clean);
    await db.delete(mediaObjects).where(eq(mediaObjects.key, clean));
  } catch {
    // Ignore invalid keys or missing objects.
  }
  await deleteLocalAsset(key);
}

export async function deleteDbMediaKeys(keys: (string | null | undefined)[]): Promise<void> {
  const valid = [...new Set(keys.filter((k): k is string => Boolean(k)).map((k) => {
    try {
      return cleanKey(k);
    } catch {
      return "";
    }
  }).filter(Boolean))];
  if (valid.length === 0) return;
  for (const k of valid) invalidateMediaMeta(k);
  await db.delete(mediaObjects).where(inArray(mediaObjects.key, valid)).catch(() => undefined);
  await Promise.all(valid.map((k) => deleteLocalAsset(k)));
}

export async function existingDbOrLocalMediaKeys(keys: (string | null | undefined)[]): Promise<Set<string>> {
  const valid = [...new Set(keys.filter((k): k is string => Boolean(k)).map((k) => {
    try {
      return cleanKey(k);
    } catch {
      return "";
    }
  }).filter(Boolean))];
  if (valid.length === 0) return new Set();

  const now = Date.now();
  const found = new Set<string>();
  const uncached: string[] = [];

  for (const k of valid) {
    const cached = existingKeyCache.get(k);
    if (cached && cached.expiresAt > now) {
      if (cached.exists) found.add(k);
    } else {
      uncached.push(k);
    }
  }
  if (uncached.length === 0) return found;

  const dbRows = await db
    .select({ key: mediaObjects.key })
    .from(mediaObjects)
    .where(inArray(mediaObjects.key, uncached))
    .catch(() => []);

  const newlyFound = new Set(dbRows.map((r) => r.key));
  for (const k of newlyFound) found.add(k);
  const missing = uncached.filter((k) => !newlyFound.has(k));
  if (missing.length > 0 && (await cachedLocalMediaRootExists())) {
    const localChecks = await Promise.all(missing.map(async (k) => ((await localMediaFileExists(k)) ? k : null)));
    for (const k of localChecks) {
      if (k) {
        found.add(k);
        newlyFound.add(k);
      }
    }
  }

  const expiresAt = now + MEDIA_META_TTL_MS;
  for (const k of uncached) {
    if (existingKeyCache.size >= 1000) {
      const oldest = existingKeyCache.keys().next().value;
      if (oldest) existingKeyCache.delete(oldest);
    }
    existingKeyCache.set(k, { exists: newlyFound.has(k), expiresAt });
  }
  return found;
}

export async function serveDbAsset(request: Request, key: string): Promise<Response> {
  let clean: string;
  try {
    clean = cleanKey(key);
  } catch {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const obj = await getMediaObjectMeta(clean);
  if (!obj) {
    return serveLocalAsset(request, clean);
  }

  const size = obj.size;
  const contentType = obj.mime;
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Content-Length": String(size),
    ETag: obj.etag,
    "Cache-Control": "public, max-age=31536000, immutable",
  };

  if (request.headers.get("if-none-match") === obj.etag) {
    return new Response(null, { status: 304, headers });
  }

  if (request.method === "HEAD" || size === 0) {
    return new Response(null, { status: 200, headers });
  }

  if (size <= CHUNK_SIZE) {
    const cachedChunk0 = hotChunkCache.get(clean, 0);
    if (cachedChunk0 && cachedChunk0.byteLength === size) {
      const copy = new Uint8Array(cachedChunk0.byteLength);
      copy.set(cachedChunk0);
      return new Response(copy, { status: 200, headers });
    }
    const [row] = await db
      .select({ data: mediaChunks.data })
      .from(mediaChunks)
      .where(and(eq(mediaChunks.key, clean), eq(mediaChunks.chunkIndex, 0)))
      .limit(1);
    if (row) {
      const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
      if (buf.byteLength === size) {
        hotChunkCache.set(clean, 0, buf);
        return new Response(new Uint8Array(buf), { status: 200, headers });
      }
    }
  }

  const stream = streamRangeFromDb(clean, 0, size - 1);
  return new Response(stream, { status: 200, headers });
}

export async function serveDbMediaFile(
  request: Request,
  key: string,
  isPrivate: boolean,
  downloadFilename?: string,
): Promise<Response> {
  let clean: string;
  try {
    clean = cleanKey(key);
  } catch {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const obj = await getMediaObjectMeta(clean);
  if (!obj) {
    return serveLocalMediaFile(request, clean, isPrivate, downloadFilename);
  }

  const size = obj.size;
  const rawMime = obj.mime;
  const ua = request.headers.get("user-agent") ?? "";
  const isSafari = /safari/i.test(ua) && !/chrome|chromium|crios|android|edg/i.test(ua);
  const contentType = !downloadFilename && rawMime === "video/quicktime" && !isSafari ? "video/mp4" : rawMime;
  const cacheControl = isPrivate ? "private, max-age=3600" : "public, max-age=86400, stale-while-revalidate=604800";

  const withDisposition = (headers: Record<string, string>): Record<string, string> => {
    if (downloadFilename) {
      headers["Content-Disposition"] = `attachment; filename="${downloadFilename}"`;
    }
    return headers;
  };

  if (size === 0) {
    return new Response(null, {
      status: 200,
      headers: withDisposition({
        "Content-Type": contentType,
        "Content-Length": "0",
        "Accept-Ranges": "bytes",
        "Cache-Control": cacheControl,
      }),
    });
  }

  const range = downloadFilename ? null : parseRange(request.headers.get("range"), size);
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: {
        "Content-Range": `bytes */${size}`,
        "Cache-Control": "no-store",
      },
    });
  }

  if (range) {
    const length = range.end - range.start + 1;
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Length": String(length),
      "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
      "Accept-Ranges": "bytes",
      ETag: obj.etag,
      "Cache-Control": cacheControl,
    };
    if (request.method === "HEAD") {
      return new Response(null, { status: 206, headers });
    }
    return new Response(streamRangeFromDb(clean, range.start, range.end), {
      status: 206,
      headers,
    });
  }

  if (!downloadFilename && request.headers.get("if-none-match") === obj.etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: obj.etag,
        "Accept-Ranges": "bytes",
        "Cache-Control": cacheControl,
      },
    });
  }

  const headers = withDisposition({
    "Content-Type": contentType,
    "Content-Length": String(size),
    "Accept-Ranges": "bytes",
    ETag: obj.etag,
    "Cache-Control": cacheControl,
  });
  if (request.method === "HEAD") {
    return new Response(null, { status: 200, headers });
  }
  return new Response(streamRangeFromDb(clean, 0, size - 1), {
    status: 200,
    headers,
  });
}
