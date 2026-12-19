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

  return {¶»§q«^