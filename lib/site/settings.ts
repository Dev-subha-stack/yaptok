import "server-only";
import { cache } from "react";
import { DEFAULT_SETTINGS, readSettings, type PublicSettings } from "./settings-core";
import { querySettings } from "@/src/db/queries.ts";

/**
 * The site settings, read once per request from Cloud SQL.
 */
export const getSettings = cache(async (): Promise<PublicSettings> => {
  try {
    const rows = await querySettings();
    if (!rows || rows.length === 0) return DEFAULT_SETTINGS;
    return readSettings(rows);
  } catch (error) {
    console.error("Failed to load site settings:", error);
    return DEFAULT_SETTINGS;
  }
});
