import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { getNeonAuth } from "@/lib/auth/neon";
import { verifyYapinSessionToken } from "./yapin-oauth.ts";
import { getOrCreateNeonUser, getUserById, type SyncedUser } from "../db/users.ts";

/** Legacy cookie name retained for signed Yapin sessions only. */
export const SESSION_COOKIE_NAME = "yaptok_fb_token";

type CachedViewer = {
  id: string;
  banned: boolean;
  expiresAt: number;
};

const MEDIA_VIEWER_TTL_MS = 20_000;
const mediaViewerCache = new Map<string, CachedViewer>();

function tokenKey(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 32);
}

function pruneCache<T extends { expiresAt: number }>(map: Map<string, T>, maxSize = 400) {
  if (map.size < maxSize) return;
  const now = Date.now();
  for (const [key, value] of map.entries()) {
    if (value.expiresAt <= now) map.delete(key);
  }
  while (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

/**
 * Kept as a compatibility export for callers that used the old name.
 * Firebase ID tokens are no longer accepted; only signed Yapin tokens are
 * verified here. Neon Managed Better Auth sessions are read via getSession().
 */
export async function verifyFirebaseToken(token: string): Promise<SyncedUser | null> {
  if (!token || !token.startsWith("yt1.")) return null;

  const payload = verifyYapinSessionToken(token);
  if (!payload) return null;

  const user = await getUserById(payload.sub);
  if (!user || user.uid !== payload.uid || user.banned) return null;
  return user;
}

async function getNeonSessionUser(): Promise<SyncedUser | null> {
  try {
    const { data } = await getNeonAuth().getSession();
    const identity = data?.user;
    if (!identity?.id || !identity.email) return null;

    const user = await getOrCreateNeonUser(
      identity.id,
      identity.email,
      identity.name ?? undefined,
      identity.image ?? null,
      identity.emailVerified === true,
    );

    return user.banned ? null : user;
  } catch (error) {
    console.error("Failed to read Neon Auth session:", error instanceof Error ? error.message : String(error));
    return null;
  }
}

function readTokenFromRequest(request?: Request): Promise<string> | string {
  const authHeader = request?.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (token) return token;
  }
  return cookies().then((cookieStore) => cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "");
}

/**
 * Resolves signed Yapin bearer/cookie sessions first, then the Neon Managed
 * Better Auth session attached to the current request.
 */
export async function getAuthFromRequest(request?: Request): Promise<SyncedUser | null> {
  const token = await readTokenFromRequest(request);
  if (token.startsWith("yt1.")) return verifyFirebaseToken(token);
  return getNeonSessionUser();
}

/**
 * Short-lived viewer cache for media range/segment requests. Neon sessions
 * are resolved once per viewer window; Yapin tokens remain supported.
 */
export async function getMediaViewerIdFromRequest(request?: Request): Promise<string | null> {
  const token = await readTokenFromRequest(request);
  const cacheKey = token ? tokenKey(token) : "neon-session";
  const now = Date.now();
  const cached = mediaViewerCache.get(cacheKey);
  if (cached && cached.expiresAt > now) return cached.banned ? null : cached.id;

  const user = token.startsWith("yt1.")
    ? await verifyFirebaseToken(token)
    : await getNeonSessionUser();
  if (!user || user.banned) return null;

  pruneCache(mediaViewerCache);
  mediaViewerCache.set(cacheKey, {
    id: user.id,
    banned: false,
    expiresAt: now + MEDIA_VIEWER_TTL_MS,
  });
  return user.id;
}

/** Per-request cached session lookup for Server Components and route handlers. */
export const getServerSessionUser = cache(async (): Promise<SyncedUser | null> => {
  await connection();
  const cookieStore = await cookies();
  const externalToken = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
  if (externalToken.startsWith("yt1.")) {
    const externalUser = await verifyFirebaseToken(externalToken);
    if (externalUser) return externalUser;
  }
  return getNeonSessionUser();
});
