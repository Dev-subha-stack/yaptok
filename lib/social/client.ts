"use client";

import { getMemoryToken } from "@/src/lib/client-token.ts";

export type RpcResult<T> = { ok: true; data: T } | { ok: false; code: string };

/** Only Yapin's signed bearer token is forwarded explicitly; Neon Auth uses HttpOnly cookies. */
async function currentBearerToken(): Promise<string | null> {
  const token = getMemoryToken();
  return token?.startsWith("yt1.") ? token : null;
}

/** Calls one of the server RPC actions backed by Neon PostgreSQL and Drizzle. */
export async function callRpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<RpcResult<T>> {
  try {
    const token = await currentBearerToken();
    const res = await fetch("/api/rpc", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ fn, args }),
    });
    const json = (await res.json().catch(() => null)) as { data?: T; error?: { code?: string } } | null;
    if (!res.ok || json?.error) {
      return { ok: false, code: json?.error?.code ?? "error" };
    }
    return { ok: true, data: json?.data as T };
  } catch {
    return { ok: false, code: "error" };
  }
}

/** Where to send a signed out person who tapped something that needs an account. */
export function loginUrl(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`;
}
