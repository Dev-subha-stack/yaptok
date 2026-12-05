import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { UploadStorage } from "@/lib/upload/handlers";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function localMediaRoot(): string {
  const configured = process.env.LOCAL_MEDIA_DIR?.trim();
  return path.resolve(/*turbopackIgnore: true*/ configured || path.join(process.cwd(), ".yaptok-media"));
}

function safeResolve(key: string): string {
  const root = localMediaRoot();
  const clean = key.replace(/^\/+/, "");
  if (!clean || clean.includes("\0") || clean.split("/").some((seg) => seg === "..")) {
    throw new Error("invalid media key");
  }
  const full = path.resolve(root, clean);
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error("path escapes media root");
  }
  return full;
}

function multipartDir(uploadId: string): string {
  if (!UUID_RE.test(uploadId)) throw new Error("invalid upload id");
  return safeResolve(`.multipart/${uploadId.toLowerCase()}`);
}

/**
 * Built-in server disk storage used automatically when external R2 bucket
 * credentials are not configured, supporting multipart uploads and HTTP Range
 * video streaming.
 */
export function createLocalUploadStorage(): UploadStorage {
  return {
    async createMultipart() {
      const uploadId = randomUUID();
      await mkdir(multipartDir(uploadId), { recursive: true });
      return uploadId;
    },

    async presignPart(key, uploadId, partNumber) {
      const videoId = key.split("/")[2] ?? "";
      return `/api/upload/part?videoId=${encodeURIComponent(videoId)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=${partNumber}`;
    },

    async uploadPart(_key, uploadId, partNumber, body) {
      const dir = multipartDir(uploadId);
      await mkdir(dir, { recursive: true });
      const partPath = path.join(dir, `part-${partNumber}`);
      await writeFile(partPath, body);
      const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
      return `"${hash}-${body.byteLength}"`;
    },

    async completeMultipart(key, uploadId, parts) {
      const dir = multipartDir(uploadId);
      const target = safeResolve(key);
      await mkdir(path.dirname(target), { recursive: true });
      const tmp = `${target}.${randomUUID()}.tmp`;
      const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      const out = createWriteStream(tmp);
      try {
        for (const part of ordered) {
          const partPath = path.join(dir, `part-${part.partNumber}`);
          await pipeline(createReadStream(partPath), out, { end: false });
        }
        await new Promise<void>((resolve, reject) => {
          out.on("error", reject);
          out.end(() => resolve());
        });
        await rename(tmp, target);
      } catch (err) {
        out.destroy();
        await rm(tmp, { force: true }).catch(() => undefined);
        throw err;
      }
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    },

    async abortMultipart(_key, uploadId) {
      await rm(multipartDir(uploadId), { recursive: true, force: true }).catch(() => undefined);
    },

    async objectSize(key) {
      try {
        const info = await stat(/*turbopackIgnore: true*/ safeResolve(key));
        return info.isFile() ? info.size : null;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
  };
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

export async function saveLocalAsset(key: string, body: Buffer): Promise<void> {
  const fullPath = safeResolve(key);
  await mkdir(path.dirname(fullPath), { recursive: true });
  const tmp = `${fullPath}.${randomUUID()}.tmp`;
  await writeFile(tmp, body);
  await rename(tmp, fullPath);
}

export async function deleteLocalAsset(key: string): Promise<void> {
  try {
    await rm(safeResolve(key), { force: true });
  } catch {
    // Ignore invalid or missing local asset keys.
  }
}

export async function localMediaRootExists(): Promise<boolean> {
  try {
    const info = await stat(/*turbopackIgnore: true*/ localMediaRoot());
    return info.isDirectory();
  } catch {
    return false;
  }
}

export async function localMediaFileExists(key: string): Promise<boolean> {
  try {
    const info = await stat(/*turbopackIgnore: true*/ safeResolve(key));
    return info.isFile();
  } catch {
    return false;
  }
}

export async function serveLocalAsset(request: Request, key: string): Promise<Response> {
  void request;
  let fullPath: string;
  try {
    fullPath = safeResolve(key);
  } catch {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  let size: number;
  try {
    const info = await stat(/*turbopackIgnore: true*/ fullPath);
    if (!info.isFile()) {
      return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    size = info.size;
  } catch {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const ext = fullPath.split(".").pop()?.toLowerCase() ?? "";
  const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
  const stream = Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ fullPath)) as ReadableStream;
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(size),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

function playbackMimeForRequest(rawMime: string, request: Request, downloadFilename?: string): string {
  if (downloadFilename || rawMime !== "video/quicktime") return rawMime;
  const ua = request.headers.get("user-agent") ?? "";
  const isSafari = /safari/i.test(ua) && !/chrome|chromium|crios|android|edg/i.test(ua);
  return isSafari ? rawMime : "video/mp4";
}

export async function serveLocalMediaFile(
  request: Request,
  key: string,
  isOwner: boolean,
  downloadFilename?: string,
): Promise<Response> {
  let fullPath: string;
  try {
    fullPath = safeResolve(key);
  } catch {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  let size: number;
  try {
    const info = await stat(/*turbopackIgnore: true*/ fullPath);
    if (!info.isFile()) {
      return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    size = info.size;
  } catch {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const ext = fullPath.split(".").pop()?.toLowerCase() ?? "";
  const contentType = playbackMimeForRequest(MIME_BY_EXT[ext] ?? "application/octet-stream", request, downloadFilename);
  const cacheControl = isOwner ? "private, max-age=0, must-revalidate" : "private, max-age=300";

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
    const stream = Readable.toWeb(
      createReadStream(/*turbopackIgnore: true*/ fullPath, { start: range.start, end: range.end }),
    ) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(length),
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Accept-Ranges": "bytes",
        "Cache-Control": cacheControl,
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(/*turbopackIgnore: true*/ fullPath)) as ReadableStream;
  return new Response(stream, {
    status: 200,
    headers: withDisposition({
      "Content-Type": contentType,
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Cache-Control": cacheControl,
    }),
  });
}
