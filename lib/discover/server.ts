import "server-only";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { mediaBase } from "@/lib/feed/server";
import { getFlags } from "@/lib/flags";
import { evaluateFlag } from "@/lib/flags-core";
import { cleanQuery, cleanTag, readDiscover, readSearch, readTagPage, type DiscoverData, type SearchResults, type TagPage } from "./types";
import { queryDiscoverPage, queryHashtagPage, querySearchAll } from "@/src/db/queries.ts";

export type TagState =
  | { kind: "no-db" }
  | { kind: "off" }
  | { kind: "missing" }
  | { kind: "found"; page: TagPage; mediaBase: string | null };

/** One hashtag's page. Reads the request, so call it inside <Suspense>. */
export async function tagState(raw: string): Promise<TagState> {
  await connection();
  const [user, { flags }] = await Promise.all([getCurrentUser(), getFlags()]);
  const id = user?.id ?? null;
  if (!evaluateFlag(flags.find((f) => f.key === "hashtags"), id)) return { kind: "off" };
  const tag = cleanTag(raw);
  if (!tag) return { kind: "missing" };
  try {
    const page = readTagPage(await queryHashtagPage(id, tag));
    return page ? { kind: "found", page, mediaBase: mediaBase() } : { kind: "missing" };
  } catch (error) {
    console.error("Failed to load hashtag page:", error);
    return { kind: "missing" };
  }
}

export type SearchState =
  | { kind: "no-db" }
  | { kind: "off" }
  | { kind: "ready"; q: string; results: SearchResults | null; discover: DiscoverData | null; mediaBase: string | null; tagsOn: boolean; signedIn: boolean };

/** The search page: results for ?q=, or Discover when nothing is typed. */
export async function searchState(rawQ: unknown): Promise<SearchState> {
  await connection();
  const [user, { flags }] = await Promise.all([getCurrentUser(), getFlags()]);
  const id = user?.id ?? null;
  const flagOnSync = (key: string) => evaluateFlag(flags.find((f) => f.key === key), id);
  if (!flagOnSync("search")) return { kind: "off" };
  const q = cleanQuery(rawQ);
  const tagsOn = flagOnSync("hashtags");
  const discoverOn = flagOnSync("discover");
  try {
    const [results, discover] = await Promise.all([
      q.length >= 2 ? querySearchAll(id, q).then((r) => readSearch(r)) : null,
      q.length < 2 && discoverOn ? queryDiscoverPage(id).then((r) => readDiscover(r)) : null,
    ]);
    return { kind: "ready", q, results, discover, mediaBase: mediaBase(), tagsOn, signedIn: user !== null };
  } catch (error) {
    console.error("Failed to load search page:", error);
    return { kind: "ready", q, results: null, discover: null, mediaBase: mediaBase(), tagsOn: false, signedIn: user !== null };
  }
}
