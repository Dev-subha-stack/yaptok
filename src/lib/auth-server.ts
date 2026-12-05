import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { adminAuth } from "./firebase-admin.ts";
import { verifyYapinSessionToken } from "./yapin-oauth.ts";
import { getOrCreateUser, getUserById, getUserByUid, type SyncedUser } from "../db/users.ts";

export const SESSION_COOKIE_NAME = "yaptok_fb_token";

type CachedViewer = {
  id: string;
  uid: string;
  banned: boolean;
  expiresAt: number;
};

const MEDIA_VIEWER_TTL_MS = 20_000;
const FIREBASE_UID_TTL_MS = 30_000;
const mediaViewerCache = new Map<string, CachedViewer>();
const firebaseUidCache = new Map<string, { uid: string; email: string; name?: string; picture: string | null; expiresAt: number }>();

function tokenKey(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 32);
}

function pruneCache<T extends { expiresAt: number }>(map: Map<string, T>, maxSize = 400) {
  if (map.size < maxSize) return;
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) map.delete(k);
  }
  while (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

async function resolveFirebaseClaims(token: string) {
  const key = tokenKey(token);
  const cached = firebaseUidCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const decoded = await adminAuth.verifyIdToken(token);
  const expMs = typeof decoded.exp === "number" ? decoded.exp * 1000 : Date.now() + FIREBASE_UID_TTL_MS;
  const entry = {
    uid: decoded.uid,
    email: typeof decoded.email === "string" ? decoded.email : "",
    name: typeof decoded.name === "string" ? decoded.name : undefined,
    picture: typeof decoded.picture === "string" ? decoded.picture : null,
    expiresAt: Math.min(Date.now() + FIREBASE_UID_TTL_MS, expMs),
  };
  if (entry.expiresAt > Date.now()) {
    pruneCache(firebaseUidCache);
    firebaseUidCache.set(key, entry);
  }
  return entry;
}

export async function verifyFirebaseToken(token: string): Promise<SyncedUser | null> {
  if (!token) return null;

  if (token.startsWith("yt1.")) {
    const payload = verifyYapinSessionToken(token);
    if (!payload) return null;
    const user = await getUserById(payload.sub);
    if (!user || user.uid !== payload.uid || user.banned) return null;
    return user;
  }

  try {
    const claims = await resolveFirebaseClaims(token);
    const existing = await getUserByUid(claims.uid);
    const user =
      existing ?? (await getOrCreateUser(claims.uid, claims.email, claims.name, claims.picture));
    if (user.banned) return null;
    return user;
  } catch {
    return null;
  }
}

function readTokenFromRequest(request?: Request): Promise<string> | string {
  const authHeader = request?.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (token) return token;
  }
  return cookies().then((c) => c.get(SESSION_COOKIE_NAME)?.value ?? "");
}

/**
 * Reads the auth token (Firebase ID token or signed Yapin' session token) from
 * the Authorization Bearer header or the HttpOnly session cookie and returns
 * the synced Cloud SQL user.
 */
export async function getAuthFromRequest(request?: Request): Promise<SyncedUser | null> {
  const token = await readTokenFromRequest(request);
  if (!token) return null;
  return verifyFirebaseToken(token);
}

/**
 * Short-TTL cached viewer id lookup for high-frequency media segment and range
 * requests so streaming a video never hammers Firebase or Cloud SQL per chunk.
 */
export async function getMediaViewerIdFromRequest(request?: Request): Promise<string | null> {
  const token = await readTokenFromRequest(request);
  if (!token) return null;

  const key = tokenKey(token);
  const now = Date.now();
  const cached = mediaViewerCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.banned ? null : cached.id;
  }

  const user = await verifyFirebaseToken(token);
  if (!user) return null;
  pruneCache(mediaViewerCache);
  mediaViewerCache.set(key, {
    id: user.id,
    uid: user.uid,
    banned: user.banned,
    expiresAt: now + MEDIA_VIEWER_TTL_MS,
  });
  return user.banned ? null : user.id;
}

/** Per-request cached server session lookup for Server Components. */
export const getServerSessionUser = cache(async (): Promise<SyncedUser | null> => {
  await connection();
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
  if (!token) return null;
  return verifyFirebaseToken(token);
});
