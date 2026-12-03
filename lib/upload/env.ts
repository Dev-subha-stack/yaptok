import "server-only";

/** The names of the R2 settings. Server only: never prefix them with NEXT_PUBLIC. */
export const R2_ENV = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"] as const;

export type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Another S3 address than R2's own (R2_ENDPOINT), for local testing. Usually unset. */
  endpoint?: string;
};

/**
 * Reads the R2 settings at request time, like lib/supabase/env.ts, so one
 * Docker image works with whatever is in /opt/yaptok/.env.
 * Returns null when any of the four is missing. R2_ENDPOINT is optional: it
 * points the same code at another S3 compatible store (scripts/local-stack.mjs
 * uses it for its stand in).
 */
export function readR2Config(): R2Config | null {
  const env = process.env;
  const endpointRaw = env["R2_ENDPOINT"]?.trim();
  const endpoint = endpointRaw && /^https?:\/\//.test(endpointRaw) ? endpointRaw.replace(/\/+$/, "") : undefined;
  let accountId = env["R2_ACCOUNT_ID"]?.trim() ?? "";
  if (!accountId && endpoint) {
    const match = /^https?:\/\/([a-z0-9-]+)\.r2\.cloudflarestorage\.com/i.exec(endpoint);
    if (match) accountId = match[1];
  }
  const accessKeyId = env["R2_ACCESS_KEY_ID"]?.trim() ?? "";
  const secretAccessKey = env["R2_SECRET_ACCESS_KEY"]?.trim() ?? "";
  const bucket = env["R2_BUCKET"]?.trim() ?? "";
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  return { accountId, accessKeyId, secretAccessKey, bucket, ...(endpoint ? { endpoint } : {}) };
}
