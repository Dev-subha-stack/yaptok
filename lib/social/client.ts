"use client";

import { auth } from "@/src/lib/firebase.ts";
import { getMemoryToken, setMemoryToken } from "@/src/lib/client-token.ts";

export type RpcResult<T> = { ok: true; data: T } | { ok: false; code: string };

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

/**
 * Calls one of the server RPC actions backed by Cloud SQL and Drizzle.
 */
export async function callRpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<RpcResult<T>> {
  try {
    const token = await currentBearerToken();
    const res = await fetch("/api/rpc", {
      method: "POST",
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
