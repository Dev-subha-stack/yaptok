import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { adminAuth } from "./firebase-admin.ts";
import { getOrCreateUser, type SyncedUser } from "../db/users.ts";

export const SESSION_COOKIE_NAME = "yaptok_fb_token";

export async function verifyFirebaseToken(token: string): Promise<SyncedUser | null> {
  if (!token) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const user = await getOrCreateUser(
      decoded.uid,
      typeof decoded.email === "string" ? decoded.email : "",
      typeof decoded.name === "string" ? decoded.name : undefined,
      typeof decoded.picture === "string" ? decoded.picture : null,
    );
    if (user.banned) return null;
    return user;
  } catch {
    return null;
  }
}

/**
 * Reads the Firebase ID token from the Authorization Bearer header (if passed)
 * or the HttpOnly session cookie, verifies it with Firebase Admin, and returns
 * the synced Cloud SQL user.
 */
export async function getAuthFromRequest(request?: Request): Promise<SyncedUser | null> {
  const authHeader = request?.headers.get("authorization");
  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    if (token) return verifyFirebaseToken(token);
  }
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
  if (!token) return null;
  return verifyFirebaseToken(token);
}

/** Per-request cached server session lookup for Server Components. */
export const getServerSessionUser = cache(async (): Promise<SyncedUser | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
  if (!token) return null;
  return verifyFirebaseToken(token);
});
