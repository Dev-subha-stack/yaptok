import "server-only";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { flagOn } from "@/lib/flags";
import {
  adminReadAccounts,
  adminReadFlags,
  adminReadLog,
  adminReadReports,
  adminReadSettings,
  adminReadStats,
  adminReadVideos,
} from "@/src/db/admin-queries.ts";

export type AdminGate =
  | { kind: "preview" }
  | { kind: "ready"; db: string; userId: string };

/**
 * Who may see a page under /admin.
 * Reads the request, so call it inside <Suspense>.
 */
export async function adminGate(): Promise<AdminGate> {
  await connection();
  const user = await getCurrentUser();
  if (!user?.admin || !(await flagOn("admin", user.id))) notFound();
  return { kind: "ready", db: user.id, userId: user.id };
}

/** Calls one of the admin_* read functions backed by Cloud SQL. */
export async function adminRead(userId: string, fn: string, args: Record<string, unknown> = {}): Promise<unknown> {
  try {
    switch (fn) {
      case "admin_flags":
        return await adminReadFlags(userId);
      case "admin_settings":
        return await adminReadSettings(userId);
      case "admin_videos":
        return await adminReadVideos(userId, {
          q: typeof args.p_q === "string" ? args.p_q : "",
          state: typeof args.p_state === "string" ? args.p_state : "all",
        });
      case "admin_accounts":
        return await adminReadAccounts(userId, {
          q: typeof args.p_q === "string" ? args.p_q : "",
          state: typeof args.p_state === "string" ? args.p_state : "all",
        });
      case "admin_reports":
        return await adminReadReports(userId, args.p_status === "closed" ? "closed" : "open");
      case "admin_log_page":
        return await adminReadLog(userId, typeof args.p_limit === "number" ? args.p_limit : 100);
      case "admin_stats":
        return await adminReadStats(userId, typeof args.p_days === "number" ? args.p_days : 14);
      default:
        return null;
    }
  } catch (error) {
    console.error(`adminRead(${fn}) failed:`, error);
    return null;
  }
}
