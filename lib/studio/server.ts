import "server-only";
import { connection } from "next/server";
import { getCurrentUser, type CurrentUser } from "@/lib/auth";
import { mediaBase } from "@/lib/feed/server";
import { clampStudioDays, type StudioAnalytics } from "./types";
import { queryCreatorStudioAnalytics } from "@/src/db/queries.ts";

export type StudioState =
  | { kind: "signed-out" }
  | { kind: "needs-onboarding"; user: CurrentUser }
  | { kind: "ready"; analytics: StudioAnalytics; mediaBase: string | null };

/** Creator Studio analytics for the signed-in creator. Reads cookies, so call inside <Suspense>. */
export async function studioState(rawDays: unknown): Promise<StudioState> {
  await connection();
  const user = await getCurrentUser();
  if (!user) return { kind: "signed-out" };
  if (!user.onboarded) return { kind: "needs-onboarding", user };
  const days = clampStudioDays(rawDays);
  const analytics = await queryCreatorStudioAnalytics(user.id, days);
  if (!analytics) return { kind: "signed-out" };
  return {
    kind: "ready",
    analytics,
    mediaBase: mediaBase(),
  };
}
