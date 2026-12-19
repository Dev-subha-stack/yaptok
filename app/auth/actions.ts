"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getNeonAuth } from "@/lib/auth/neon";
import { safeNext } from "@/lib/accounts/redirect";
import { getOrCreateNeonUser, type SyncedUser } from "@/src/db/users";
import type { SessionUser } from "@/lib/store/session";

type AuthIdentity = {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
  emailVerified?: boolean;
};

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}

function toSessionUser(user: SyncedUser): SessionUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    onboarded: user.onboarded,
  };
}

async function syncIdentity(identity: AuthIdentity) {
  if (!identity.id || !identity.email) {
    throw new Error("Neon Auth did not return a verified email address.");
  }

  const user = await getOrCreateNeonUser(
    identity.id,
    identity.email,
    identity.name ?? undefined,
    identity.image ?? null,
    identity.emailVerified === true,
  );

  if (user.banned) {
    throw new Error("This account has been banned for breaking the rules.");
  }

  return { user: toSessionUser(user), admin: user.admin };
}

async function currentOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const origin = requestHeaders.get("origin");
  const forwardedHost = requestHeaders.get("x-forwarded-host");
  const host = forwardedHost ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") ?? "https";

  try {
    const candidate = origin ?? (host ? `${protocol}://${host}` : process.env.APP_URL);
    if (candidate) {
      const url = new URL(candidate);
      const isLocalhost = url.hostname === "localhost" && url.protocol === "http:";
      if (url.protocol === "https:" || isLocalhost) return url.origin;
    }
  } catch {
    // Fall through to the configured production origin.
  }

  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  throw new Error("Could not determine the YapTok app URL.");
}

export async function signInNeonEmail(input: { email: string; password: string }) {
  try {
    const { data, error } = await getNeonAuth().signIn.email({
      email: input.email.trim(),
      password: input.password,
    });
    if (error) return { error: errorMessage(error, "Sign in failed. Check your details and try again.") };
    if (!data?.user) return { error: "Neon Auth did not return a user session." };

    return await syncIdentity(data.user as AuthIdentity);
  } catch (error) {
    return { error: errorMessage(error, "Sign in failed. Please try again.") };
  }
}

export async function signUpNeonEmail(input: { email: string; password: string }) {
  try {
    const email = input.email.trim();
    const name = email.split("@")[0]?.slice(0, 50) || "YapTok user";
    const { data, error } = await getNeonAuth().signUp.email({
      email,
      password: input.password,
      name,
    });
    if (error) return { error: errorMessage(error, "Could not create your account. Try again.") };
    if (!data?.user) return { error: "Your account was created, but no user session was returned. Try signing in." };

    return await syncIdentity(data.user as AuthIdentity);
  } catch (error) {
    return { error: errorMessage(error, "Could not create your account. Try again.") };
  }
}

/** Start Google OAuth through Neon Managed Better Auth. */
export async function signInNeonGoogle(nextPath: string) {
  try {
    const origin = await currentOrigin();
    const next = safeNext(nextPath, "/");
    const callbackURL = `${origin}/auth/callback?next=${encodeURIComponent(next)}`;
    const { data, error } = await getNeonAuth().signIn.social({
      provider: "google",
      callbackURL,
      newUserCallbackURL: callbackURL,
      errorCallbackURL: `${origin}/login?error=google`,
    });

    if (error) return { error: errorMessage(error, "Could not start Google sign-in.") };
    if (data?.url) redirect(data.url);
    return { error: "Google sign-in did not return an authorization URL." };
  } catch (error) {
    // Next.js redirect is a control-flow exception and must pass through.
    if (error && typeof error === "object" && "digest" in error) throw error;
    return { error: errorMessage(error, "Could not start Google sign-in.") };
  }
}

export async function requestNeonPasswordReset(input: { email: string }) {
  try {
    const origin = await currentOrigin();
    await getNeonAuth().requestPasswordReset({
      email: input.email.trim(),
      redirectTo: `${origin}/login?passwordReset=1`,
    });
    return { ok: true };
  } catch (error) {
    return { error: errorMessage(error, "Could not send the password reset email.") };
  }
}

export async function signOutNeon() {
  try {
    await getNeonAuth().signOut();
    return { ok: true };
  } catch (error) {
    return { error: errorMessage(error, "Could not sign out. Please try again.") };
  }
}


/** Delete the current Neon Managed Better Auth identity after the YapTok profile is removed. */
export async function deleteNeonAccount() {
  try {
    const { data: session } = await getNeonAuth().getSession();
    if (!session?.user) return { ok: true };
    const { error } = await getNeonAuth().deleteUser();
    if (error) return { error: errorMessage(error, "Could not delete your authentication account.") };
    return { ok: true };
  } catch (error) {
    return { error: errorMessage(error, "Could not delete your authentication account.") };
  }
}


/** Delete the current Neon Managed Better Auth identity after the YapTok profile is removed. */
export async function deleteNeonAccount() {
  try {
    const { data: session } = await getNeonAuth().getSession();
    if (!session?.user) return { ok: true };
    const { error } = await getNeonAuth().deleteUser();
    if (error) return { error: errorMessage(error, "Could not delete your authentication account.") };
    return { ok: true };
  } catch (error) {
    return { error: errorMessage(error, "Could not delete your authentication account.") };
  }
}
