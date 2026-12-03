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

/**
 * All flags, read once per request from Cloud SQL.
 */
export const getFlags = cache(async (): Promise<FlagsResult> => {
  try {
    const flags = await queryFlags();
    if (flags.length === 0) return fallback();
    return { source: "table", flags };
  } catch (error) {
    console.error("Failed to load feature flags:", error);
    return fallback();
  }
});

/**
 * Is the feature on for this person?
 */
export async function flagOn(key: string, userId?: string | null): Promise<boolean> {
  const { flags } = await getFlags();
  const id = userId === undefined ? ((await getCurrentUser())?.id ?? null) : userId;
  return evaluateFlag(
    flags.find((f) => f.key === key),
    id,
  );
}

/**
 * Every flag evaluated for one person, for the browser store.
 */
export async function evaluateAllFlags(userId: string | null): Promise<Record<string, boolean>> {
  const { flags } = await getFlags();
  return Object.fromEntries(flags.map((f) => [f.key, evaluateFlag(f, userId)]));
}
