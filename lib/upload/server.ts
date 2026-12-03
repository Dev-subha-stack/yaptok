import "server-only";
import { connection } from "next/server";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { flagOn } from "@/lib/flags";
import { getSettings } from "@/lib/site/settings";
import type { PublicSettings } from "@/lib/site/settings-core";

export type UploadPageState =
  | { kind: "no-db"; settings: PublicSettings }
  | { kind: "off" }
  | { kind: "signed-out" }
  | { kind: "not-onboarded" }
  | { kind: "ready"; user: CurrentUser; configured: boolean; recordOn: boolean; settings: PublicSettings };

/** What /upload should show. Reads the request, so call it inside <Suspense>. */
export async function uploadPageState(): Promise<UploadPageState> {
  await connection();
  const settings = await getSettings();
  const user = await getCurrentUser();
  if (!(await flagOn("upload", user?.id ?? null))) return { kind: "off" };
  if (!user) return { kind: "signed-out" };
  if (!user.onboarded) return { kind: "not-onboarded" };
  return {
    kind: "ready",
    user,
    configured: true,
    recordOn: await flagOn("record", user.id),
    settings,
  };
}
