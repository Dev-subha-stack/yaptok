import "server-only";
import { cache } from "react";
import type { SessionUser } from "@/lib/store/session";
import { getServerSessionUser } from "@/src/lib/auth-server.ts";

export type CurrentUser = SessionUser & {
  email: string | null;
  bio: string;
  verified: boolean;
  admin: boolean;
};

/**
 * The signed in person and their profile, read once per request.
 * Returns null when signed out.
 * Only call it inside a <Suspense> boundary: it reads the session cookie.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const user = await getServerSessionUser();
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    bio: user.bio,
    onboarded: user.onboarded,
    verified: user.verified,
    admin: user.admin,
  };
});

/** Strip a CurrentUser down to what the browser store may hold. */
export function toSessionUser(user: CurrentUser): SessionUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    onboarded: user.onboarded,
  };
}
