import "server-only";
import { createNeonAuth } from "@neon/auth/next/server";

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;

let instance: NeonAuthInstance | undefined;

/**
 * Lazily create Managed Better Auth so production builds can type-check
 * without requiring local secrets. Runtime requests fail closed if the
 * required Neon configuration is missing.
 */
export function getNeonAuth(): NeonAuthInstance {
  if (instance) return instance;

  const baseUrl = process.env.NEON_AUTH_BASE_URL;
  const cookieSecret = process.env.NEON_AUTH_COOKIE_SECRET;

  if (!baseUrl) {
    throw new Error("NEON_AUTH_BASE_URL is not configured.");
  }
  if (!cookieSecret || cookieSecret.length < 32) {
    throw new Error("NEON_AUTH_COOKIE_SECRET must contain at least 32 characters.");
  }

  instance = createNeonAuth({
    baseUrl,
    cookies: { secret: cookieSecret },
  });
  return instance;
}
