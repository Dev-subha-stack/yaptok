import { connection } from "next/server";
import { SessionProvider } from "@/components/SessionProvider";
import { getCurrentUser, toSessionUser } from "@/lib/auth";
import { mediaBase } from "@/lib/feed/server";
import { evaluateAllFlags } from "@/lib/flags";
import { getSettings } from "@/lib/site/settings";

/**
 * Reads the request once per page (session cookie, flags, site settings) and
 * hands the result to the browser store.
 */
export async function SessionLoader() {
  await connection();
  const user = await getCurrentUser();
  const [flags, settings] = await Promise.all([evaluateAllFlags(user?.id ?? null), getSettings()]);
  return (
    <SessionProvider
      config={{ url: "cloudsql", key: "firebase" }}
      user={user ? toSessionUser(user) : null}
      flags={flags}
      admin={user?.admin === true}
      settings={settings}
      mediaBase={mediaBase()}
    />
  );
}
