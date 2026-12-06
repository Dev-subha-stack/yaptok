import "server-only";
import { connection } from "next/server";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { getFlags } from "@/lib/flags";
import { evaluateFlag } from "@/lib/flags-core";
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
  const [settings, user, { flags }] = await Promise.all([getSettings(), getCurrentUser(), getFlags()]);
  const uid = user?.id ?? null;
  if (!evaluateFlag(flags.find((f) => f.key === "upload"), uid)) return { kind: "off" };
  if (!user) return { kind: "signed-out" };
  if (!user.onboarded) return { kind: "not-onboarded" };
  return {
    kind: "ready",
    user,
    configured: true,
    recordOn: evaluateFlag(flags.find((f) => f.key === "record"), user.id),
    settings,
  };
}
