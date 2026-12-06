import "server-only";
import { cache } from "react";
import { getCurrentUser } from "@/lib/auth";
import { FALLBACK_MODES, evaluateFlag, type Flag } from "@/lib/flags-core";
import { queryFlags } from "@/src/db/queries.ts";

export type FlagsResult = {
  source: "table" | "fallback";
  flags: Flag[];
};

function fallback(): FlagsResult {
  return {
    source: "fallback",
    flags: Object.entries(FALLBACK_MODES).map(([key, mode]) => ({
      key,
      label: key,
      description: "Built in default, the flags table could not be read.",
      mode,
      users: [],
      updated_at: null,
    })),
  };
}

const FLAGS_TTL_MS = 120_000;
let cachedFlags: { value: FlagsResult; expiresAt: number } | null = null;
let inflightFlags: Promise<FlagsResult> | null = null;

export function invalidateFlagsCache() {
  cachedFlags = null;
  inflightFlags = null;
}

/**
 * All flags, cached briefly across requests and deduplicated per render pass.
 */
export const getFlags = cache(async (): Promise<FlagsResult> => {
  const now = Date.now();
  if (cachedFlags && cachedFlags.expiresAt > now) {
    return cachedFlags.value;
  }
  if (!inflightFlags) {
    inflightFlags = (async () => {
      try {
        const flags = await queryFlags();
        const result: FlagsResult = flags.length === 0 ? fallback() : { source: "table", flags };
        cachedFlags = { value: result, expiresAt: Date.now() + FLAGS_TTL_MS };
        return result;
      } catch (error) {
        console.error("Failed to load feature flags:", error);
        return fallback();
      } finally {
        inflightFlags = null;
      }
    })();
  }
  return inflightFlags;
});

/**
 * Is the feature on for this person?
 */
export async function flagOn(key: string, userId?: string | null): Promise<boolean> {
  const { flags } = await getFlags();
  const flag = flags.find((f) => f.key === key);
  if (!flag || flag.mode === "off") return false;
  if (flag.mode === "everyone") return true;
  const id = userId === undefined ? ((await getCurrentUser())?.id ?? null) : userId;
  return evaluateFlag(flag, id);
}

/**
 * Every flag evaluated for one person, for the browser store.
 */
export async function evaluateAllFlags(userId: string | null): Promise<Record<string, boolean>> {
  const { flags } = await getFlags();
  return Object.fromEntries(flags.map((f) => [f.key, evaluateFlag(f, userId)]));
}
