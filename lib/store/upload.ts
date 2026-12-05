"use client";

import { create } from "zustand";
import { STATUS_POLL_MS, processingLine, type LiveStatus } from "@/lib/processing/status";
import { CompressionCancelled, compressVideoFile, extractPosterThumbnail } from "@/lib/upload/compress";
import type { CompressPresetId } from "@/lib/upload/compress-rules";
import { SpeedMeter, UploadCancelled, uploadParts, xhrPutPart, type SignedPart } from "@/lib/upload/parts";
import {
  DEFAULT_LIMITS,
  MAX_UPLOAD_BYTES,
  fileProblemCode,
  parseHashtags,
  uploadErrorText,
  videoTypeFor,
  type UploadLimits,
  type Visibility,
} from "@/lib/upload/rules";
import { auth } from "@/src/lib/firebase.ts";
import { getMemoryToken, setMemoryToken } from "@/src/lib/client-token.ts";

/**
 * Where an upload is:
 *   idle         nothing picked
 *   editing      a clip is picked: caption, hashtags, cover frame, compression preset
 *   compressing  browser is finishing client-side compression before upload
 *   signing      asking the server for the part URLs
 *   uploading    the parts are going to storage
 *   finishing    joining the parts
 *   processing   the encoder has it (or it waits in the queue)
 *   live         ready: it is in the feed
 *   failed       see `error`
 */
export type UploadPhase =
  | "idle"
  | "editing"
  | "compressing"
  | "signing"
  | "uploading"
  | "finishing"
  | "processing"
  | "live"
  | "failed";

type SignResponse = { videoId: string; uploadId: string; partSize?: number; parts: SignedPart[] };

type UploadState = {
  phase: UploadPhase;
  fileName: string;
  /** An object URL of the picked file, for the preview. */
  previewUrl: string | null;
  /** What the browser measured, or null when it could not tell (some recordings). */
  durationS: number | null;
  caption: string;
  hashtagsText: string;
  coverAt: number;
  visibility: Visibility;
  preset: CompressPresetId;
  compressState: "idle" | "running" | "done";
  compressProgress: number;
  originalBytes: number;
  compressedBytes: number | null;
  savedPercent: number;
  compressNote: string | null;
  total: number;
  sent: number;
  speed: number;
  videoId: string | null;
  /** The encode: 0 to 100, or null while it waits. */
  progress: number | null;
  /** The line under the progress bar while processing. */
  line: string | null;
  error: string | null;
  /** A short line under the pick buttons, like "Upload cancelled". */
  notice: string | null;
  limits: UploadLimits;
  choose: (file: File, limits: UploadLimits) => void;
  setPreset: (preset: CompressPresetId) => void;
  /** The preview read the clip's length. Too long: back to idle with the reason. */
  setDuration: (seconds: number) => void;
  edit: (change: Partial<Pick<UploadState, "caption" | "hashtagsText" | "coverAt" | "visibility">>) => void;
  post: () => void;
  cancel: () => Promise<void>;
  reset: () => void;
};

let rawFile: File | null = null;
let compressedFile: File | null = null;
let compressedForPreset: CompressPresetId | null = null;
let compressRunId = 0;
let compressAbort: AbortController | null = null;
let compressPromise: Promise<File> | null = null;
let running: { controller: AbortController; videoId: string | null; uploadId: string | null } | null = null;
let pollTimer: ReturnType<typeof setTimeout> | undefined;

async function currentBearerToken(): Promise<string | null> {
  const mem = getMemoryToken();
  if (mem) return mem;
  if (auth.currentUser) {
    try {
      const fresh = await auth.currentUser.getIdToken();
      setMemoryToken(fresh);
      return fresh;
    } catch {
      return null;
    }
  }
  return null;
}

async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const token = await currentBearerToken();
  return {
    ...(extra ?? {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: await authHeaders({ "content-type": "application/json" }),
    body: JSON.stringify(body),
    signal,
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string; message?: string };
  if (!res.ok) throw new Error(json.message || uploadErrorText(json.error));
  return json;
}

async function uploadPosterAsset(videoFile: File, coverAt: number, signal?: AbortSignal): Promise<string | null> {
  try {
    const poster = await extractPosterThumbnail(videoFile, coverAt);
    if (!poster || signal?.aborted) return null;
    const form = new FormData();
    form.set("kind", "poster");
    form.set("file", poster);
    const res = await fetch("/api/assets", {
      method: "POST",
      credentials: "include",
      headers: await authHeaders(),
      body: form,
      signal,
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { posterUrl?: string } | null;
    return typeof json?.posterUrl === "string" ? json.posterUrl : null;
  } catch {
    return null;
  }
}

function parsePartNumber(url: string): number {
  try {
    const parsed = new URL(url, window.location.href);
    const n = Number(parsed.searchParams.get("partNumber"));
    return Number.isInteger(n) && n > 0 ? n : 1;
  } catch {
    return 1;
  }
}

async function proxyPutPart(
  videoId: string,
  uploadId: string,
  partNumber: number,
  body: Blob,
  onLoaded: (loaded: number) => void,
  signal: AbortSignal,
): Promise<string> {
  const token = await currentBearerToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload/part");
    xhr.withCredentials = true;
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("x-upload-video-id", videoId);
    xhr.setRequestHeader("x-upload-upload-id", uploadId);
    xhr.setRequestHeader("x-upload-part-number", String(partNumber));
    xhr.upload.onprogress = (e) => onLoaded(e.loaded);
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        return reject(new Error(`Server answered ${xhr.status}`));
      }
      try {
        const json = JSON.parse(xhr.responseText) as { etag?: string };
        if (!json.etag) return reject(new Error("missing ETag"));
        resolve(json.etag);
      } catch {
        reject(new Error("invalid response"));
      }
    };
    xhr.onerror = () => reject(new Error("network error"));
    xhr.ontimeout = () => reject(new Error("timed out"));
    xhr.onabort = () => reject(new UploadCancelled());
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(body);
  });
}

function blank() {
  return {
    phase: "idle" as UploadPhase,
    fileName: "",
    previewUrl: null,
    durationS: null,
    caption: "",
    hashtagsText: "",
    coverAt: 0,
    visibility: "public" as Visibility,
    preset: "balanced" as CompressPresetId,
    compressState: "idle" as "idle" | "running" | "done",
    compressProgress: 0,
    originalBytes: 0,
    compressedBytes: null as number | null,
    savedPercent: 0,
    compressNote: null as string | null,
    total: 0,
    sent: 0,
    speed: 0,
    videoId: null,
    progress: null,
    line: null,
    error: null,
    notice: null,
  };
}

function stopCompression() {
  compressRunId += 1;
  compressAbort?.abort();
  compressAbort = null;
  compressPromise = null;
}

function dropFile(previewUrl: string | null) {
  stopCompression();
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  rawFile = null;
  compressedFile = null;
  compressedForPreset = null;
}

export const useUpload = create<UploadState>((set, get) => {
  function startCompression(sourceFile: File, preset: CompressPresetId): Promise<File> {
    stopCompression();

    if (preset === "original") {
      compressedFile = sourceFile;
      compressedForPreset = preset;
      set({
        compressState: "done",
        compressProgress: 100,
        compressedBytes: sourceFile.size,
        savedPercent: 0,
        compressNote: null,
        total: sourceFile.size,
      });
      return Promise.resolve(sourceFile);
    }

    const runId = compressRunId;
    const controller = new AbortController();
    compressAbort = controller;
    compressedFile = null;
    compressedForPreset = null;

    set({
      compressState: "running",
      compressProgress: 1,
      compressedBytes: null,
      savedPercent: 0,
      compressNote: null,
    });

    const promise = compressVideoFile(sourceFile, preset, {
      signal: controller.signal,
      onProgress: (pct) => {
        if (compressRunId !== runId) return;
        set({ compressProgress: pct });
      },
    })
      .then((res) => {
        if (compressRunId !== runId) throw new CompressionCancelled();
        compressedFile = res.file;
        compressedForPreset = preset;
        compressAbort = null;
        compressPromise = null;
        set({
          compressState: "done",
          compressProgress: 100,
          compressedBytes: res.outputBytes,
          savedPercent: res.savedPercent,
          compressNote: res.note,
          total: res.outputBytes,
        });
        return res.file;
      })
      .catch((err) => {
        if (err instanceof CompressionCancelled || controller.signal.aborted) {
          throw new CompressionCancelled();
        }
        if (compressRunId !== runId) throw new CompressionCancelled();
        compressedFile = sourceFile;
        compressedForPreset = preset;
        compressAbort = null;
        compressPromise = null;
        set({
          compressState: "done",
          compressProgress: 100,
          compressedBytes: sourceFile.size,
          savedPercent: 0,
          compressNote: "Kept original clip.",
          total: sourceFile.size,
        });
        return sourceFile;
      });

    compressPromise = promise;
    return promise;
  }

  /** Asks how the encode is going until the clip is ready or failed. */
  function watch(videoId: string) {
    clearTimeout(pollTimer);
    const ask = async () => {
      if (get().videoId !== videoId || get().phase !== "processing") return;
      try {
        const res = await fetch(`/api/videos/${videoId}/status`, {
          cache: "no-store",
          credentials: "include",
          headers: await authHeaders(),
        });
        if (res.status === 403) {
          return set({ line: "Uploaded. It goes live once processing is switched on." });
        }
        if (res.ok) {
          const s = (await res.json()) as LiveStatus;
          if (s.status === "ready") return set({ phase: "live", progress: 100, line: null });
          if (s.status === "failed") return set({ phase: "failed", error: s.error || "This clip could not be processed." });
          set({ progress: s.progress, line: processingLine(s) ?? "Waiting to process" });
        } else if (res.status >= 400 && res.status < 500) {
          return;
        }
      } catch {
        // Offline for a moment: ask again next time.
      }
      pollTimer = setTimeout(ask, STATUS_POLL_MS);
    };
    pollTimer = setTimeout(ask, 150);
  }

  return {
    ...blank(),
    limits: DEFAULT_LIMITS,

    choose(picked, limits) {
      if (running) return;
      // Validate type, non-empty, and hard 2 GB ceiling before compression;
      // final post-compression size is checked against limits.maxBytes before upload.
      const preLimits = {
        maxBytes: Math.max(limits.maxBytes, MAX_UPLOAD_BYTES),
        maxSeconds: limits.maxSeconds,
      };
      const problem = fileProblemCode(picked, preLimits);
      if (problem) return set({ ...blank(), limits, notice: uploadErrorText(problem, limits) });

      dropFile(get().previewUrl);
      rawFile = picked;
      const defaultPreset: CompressPresetId = "balanced";
      set({
        ...blank(),
        limits,
        phase: "editing",
        fileName: picked.name,
        originalBytes: picked.size,
        total: picked.size,
        preset: defaultPreset,
        previewUrl: URL.createObjectURL(picked),
      });
      void startCompression(picked, defaultPreset).catch(() => undefined);
    },

    setPreset(preset) {
      const s = get();
      if (s.phase !== "editing" || !rawFile || running) return;
      if (s.preset === preset && s.compressState !== "idle") return;
      set({ preset, error: null });
      void startCompression(rawFile, preset).catch(() => undefined);
    },

    setDuration(seconds) {
      const { phase, limits, previewUrl } = get();
      if (phase !== "editing" || !rawFile || !Number.isFinite(seconds) || seconds <= 0) return;
      const problem = fileProblemCode(rawFile, { ...limits, maxBytes: MAX_UPLOAD_BYTES }, seconds);
      if (problem) {
        dropFile(previewUrl);
        return set({ ...blank(), limits, notice: uploadErrorText(problem, limits) });
      }
      // Start the cover a moment in: the very first frame is often black.
      set({ durationS: seconds, coverAt: get().coverAt || Math.min(1, seconds / 2) });
    },

    edit(change) {
      if (get().phase === "editing") set({ ...change, error: null });
    },

    post() {
      const picked = rawFile;
      const s = get();
      if (running || !picked || s.phase !== "editing") return;

      const controller = new AbortController();
      const job = { controller, videoId: null as string | null, uploadId: null as string | null };
      running = job;
      set({ error: null, notice: null, sent: 0, speed: 0 });

      void (async () => {
        try {
          let finalFile: File;
          if (s.preset === "original") {
            finalFile = picked;
          } else if (compressedFile && compressedForPreset === s.preset) {
            finalFile = compressedFile;
          } else {
            set({ phase: "compressing" });
            const activePromise = compressPromise ?? startCompression(picked, s.preset);
            finalFile = await activePromise;
            if (controller.signal.aborted) throw new UploadCancelled();
          }

          const finalProblem = fileProblemCode(finalFile, s.limits, s.durationS);
          if (finalProblem) {
            running = null;
            set({
              phase: "editing",
              total: finalFile.size,
              error: uploadErrorText(finalProblem, s.limits),
            });
            return;
          }

          const mime = videoTypeFor(finalFile) ?? videoTypeFor(picked)!;
          set({ phase: "signing", total: finalFile.size });

          const posterUrl = await uploadPosterAsset(finalFile, s.durationS ? s.coverAt : 0.4, controller.signal);
          if (controller.signal.aborted) throw new UploadCancelled();

          const signed = await postJson<SignResponse>(
            "/api/upload/sign",
            {
              caption: s.caption.trim(),
              hashtags: parseHashtags(s.hashtagsText),
              visibility: s.visibility,
              bytes: finalFile.size,
              mime,
              durationS: s.durationS,
              coverAt: s.durationS ? s.coverAt : null,
              thumbnailUrl: posterUrl,
            },
            controller.signal,
          );
          job.videoId = signed.videoId;
          job.uploadId = signed.uploadId;
          set({ phase: "uploading", videoId: signed.videoId, total: finalFile.size });

          const meter = new SpeedMeter();
          let lastPaint = 0;
          const parts = await uploadParts({
            file: finalFile,
            parts: signed.parts,
            partSize: signed.partSize,
            putPart: async (url, body, onLoaded, signal) => {
              if (url.startsWith("/")) {
                return proxyPutPart(signed.videoId, signed.uploadId, parsePartNumber(url), body, onLoaded, signal);
              }
              try {
                return await xhrPutPart(url, body, onLoaded, signal);
              } catch (err) {
                if (signal.aborted || err instanceof UploadCancelled) throw err;
                const msg = err instanceof Error ? err.message : "";
                if (msg.includes("CORS") || msg === "network error") {
                  return proxyPutPart(signed.videoId, signed.uploadId, parsePartNumber(url), body, onLoaded, signal);
                }
                throw err;
              }
            },
            signal: controller.signal,
            onProgress: (sent) => {
              const speed = meter.add(sent);
              const now = Date.now();
              if (now - lastPaint > 200 || sent === finalFile.size) {
                lastPaint = now;
                set({ sent, speed });
              }
            },
          });

          set({ phase: "finishing", sent: finalFile.size });
          await postJson("/api/upload/complete", { videoId: signed.videoId, uploadId: signed.uploadId, parts }, controller.signal);
          running = null;
          set({ phase: "processing", progress: null, line: "Waiting to process" });
          watch(signed.videoId);
        } catch (err) {
          if (err instanceof UploadCancelled || err instanceof CompressionCancelled || controller.signal.aborted) {
            return;
          }
          running = null;
          if (job.videoId && job.uploadId) {
            void postJson("/api/upload/abort", { videoId: job.videoId, uploadId: job.uploadId }).catch(() => undefined);
          }
          set({ phase: "failed", error: (err as Error).message || uploadErrorText(null) });
        }
      })();
    },

    async cancel() {
      const job = running;
      running = null;
      const { previewUrl, limits } = get();
      dropFile(previewUrl);
      clearTimeout(pollTimer);
      set({ ...blank(), limits, notice: job ? "Upload cancelled." : null });
      if (!job) return;
      job.controller.abort();
      if (job.videoId && job.uploadId) {
        await postJson("/api/upload/abort", { videoId: job.videoId, uploadId: job.uploadId }).catch(() => undefined);
      }
    },

    reset() {
      if (running) return;
      clearTimeout(pollTimer);
      dropFile(get().previewUrl);
      set({ ...blank(), limits: get().limits });
    },
  };
});
