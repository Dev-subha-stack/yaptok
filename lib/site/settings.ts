import "server-only";
import { cache } from "react";
import { DEFAULT_SETTINGS, readSettings, type PublicSettings } from "./settings-core";
import { querySettings } from "@/src/db/queries.ts";

const SETTINGS_TTL_MS = 120_000;
let cachedSettings: { value: PublicSettings; expiresAt: number } | null = null;
let inflightSettings: Promise<PublicSettings> | null = null;

export function invalidateSettingsCache() {
  cachedSettings = null;
  inflightSettings = null;
}

/**
 * The site settings, cached briefly across requests and deduplicated per render pass.
 */
export const getSettings = cache(async (): Promise<PublicSettings> => {
  const now = Date.now();
  if (cachedSettings && cachedSettings.expiresAt > now) {
    return cachedSettings.value;
  }
  if (!inflightSettings) {
    inflightSettings = (async () => {
      try {
        const rows = await querySettings();
        const result = !rows || rows.length === 0 ? DEFAULT_SETTINGS : readSettings(rows);
        cachedSettings = { value: result, expiresAt: Date.now() + SETTINGS_TTL_MS };
        return result;
      } catch (error) {
        console.error("Failed to load site settings:", error);
        return DEFAULT_SETTINGS;
      } finally {
        inflightSettings = null;
      }
    })();
  }
  return inflightSettings;
});
