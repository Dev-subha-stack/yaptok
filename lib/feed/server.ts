import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getFlags } from "@/lib/flags";
import { evaluateFlag } from "@/lib/flags-core";
import { readPublicBase } from "@/lib/media/media";
import { FEED_PAGE } from "./nav";
import { readAuthor, readClip, readClips, type Clip, type ClipAuthor } from "./types";
import { queryFeedPage, queryMyClips, queryProfilePage, queryVideoById } from "@/src/db/queries.ts";

const cachedVideoById = cache((viewerId: string | null, videoId: string) =>
  queryVideoById(viewerId, videoId.toLowerCase()),
);

const cachedProfilePage = cache((viewerId: string | null, username: string) =>
  queryProfilePage(viewerId, username),
);

/** MEDIA_PUBLIC_URL, read at request time like the other settings. */
export function mediaBase(): string | null {
  const env = process.env;
  return readPublicBase(env["MEDIA_PUBLIC_URL"]);
}

export type FeedState =
  | { kind: "no-db" }
  | { kind: "off" }
  | { kind: "not-set-up" }
  | { kind: "ready"; clips: Clip[]; mediaBase: string | null; signedIn: boolean; followingOn: boolean; followsOn: boolean };

export type FeedSource = "feed_page" | "following_page";

/** The first page of a feed. Reads the request, so call it inside <Suspense>. */
export async function feedState(first?: string, source: FeedSource = "feed_page"): Promise<FeedState> {
  await connection();
  const [user, { flags }] = await Promise.all([getCurrentUser(), getFlags()]);
  const uid = user?.id ?? null;
  const flagOnSync = (key: string) => evaluateFlag(flags.find((f) => f.key === key), uid);
  if (!flagOnSync("feed")) return { kind: "off" };

  const followsOn = flagOnSync("follows");
  const followingFlag = flagOnSync("following");

  try {
    const [feedRows, oneRow] = await Promise.all([
      source === "following_page" && !user
        ? Promise.resolve([])
        : queryFeedPage(uid, { source, limit: FEED_PAGE }),
      first ? cachedVideoById(uid, first) : Promise.resolve(null),
    ]);
    let clips = readClips(feedRows);
    const lead = readClip(oneRow);
    if (lead) clips = [lead, ...clips.filter((c) => c.id !== lead.id)];
    const followingOn = followingFlag && followsOn;
    return { kind: "ready", clips, mediaBase: mediaBase(), signedIn: user !== null, followingOn, followsOn };
  } catch (error) {
    console.error("Failed to load feed:", error);
    return { kind: "ready", clips: [], mediaBase: mediaBase(), signedIn: user !== null, followingOn: false, followsOn: false };
  }
}

export type ClipState =
  | { kind: "no-db" }
  | { kind: "off" }
  | { kind: "missing" }
  | { kind: "found"; clip: Clip };

/** One clip for /v/<id>: its title and share card, and whether it exists at all. */
export const clipState = cache(async (id: string): Promise<ClipState> => {
  await connection();
  const [user, { flags }] = await Promise.all([getCurrentUser(), getFlags()]);
  const uid = user?.id ?? null;
  if (!evaluateFlag(flags.find((f) => f.key === "feed"), uid)) return { kind: "off" };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return { kind: "missing" };
  try {
    const row = await cachedVideoById(uid, id.toLowerCase());
    const clip = readClip(row);
    return clip ? { kind: "found", clip } : { kind: "missing" };
  } catch (error) {
    console.error("Failed to load clip:", error);
    return { kind: "missing" };
  }
});

export type Profile = ClipAuthor & {
  bio: string;
  bioEmojis?: Record<string, string>;
  banned: boolean;
  followerCount: number;
  followingCount: number;
  videoCount: number;
  likeCount: number;
};

export type ProfileState =
  | { kind: "no-db" }
  | { kind: "off" }
  | { kind: "missing" }
  | {
      kind: "found";
      profile: Profile;
      clips: Clip[];
      following: boolean;
      followsYou: boolean;
      followsOn: boolean;
      mine: boolean;
      mediaBase: string | null;
      signedIn: boolean;
      tab: ProfileTab;
      tabsOn: boolean;
    };

export type ProfileTab = "clips" | "liked" | "saved";

const n = (v: unknown) => Math.max(0, Math.floor(Number(v) || 0));

/** A creator and their clips for /@username. */
export const profileState = cache(async (username: string, wanted: ProfileTab = "clips"): Promise<ProfileState> => {
  await connection();
  const [user, { flags }] = await Promise.all([getCurrentUser(), getFlags()]);
  const uid = user?.id ?? null;
  const flagOnSync = (key: string) => evaluateFlag(flags.find((f) => f.key === key), uid);
  if (!flagOnSync("profiles")) return { kind: "off" };
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) return { kind: "missing" };
  try {
    const pageRaw = await cachedProfilePage(uid, username);
    const followsOn = flagOnSync("follows");
    const page = pageRaw as {
      profile?: Record<string, unknown>;
      videos?: unknown;
      following?: boolean;
      follows_you?: boolean;
      mine?: boolean;
    } | null;
    const author = readAuthor(page?.profile);
    if (!page?.profile || !author) return { kind: "missing" };
    const p = page.profile;
    const mine = page.mine === true;
    const tabsOn = mine && flagOnSync("saves");
    const tab: ProfileTab = tabsOn ? wanted : "clips";
    const listed = tab === "clips" ? page.videos : await queryMyClips(uid, tab);
    const rawBioEmojis =
      p.bio_emojis && typeof p.bio_emojis === "object" && !Array.isArray(p.bio_emojis)
        ? (p.bio_emojis as Record<string, unknown>)
        : {};
    const bioEmojis: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawBioEmojis)) {
      if (typeof v === "string" && v) bioEmojis[k] = v;
    }
    return {
      kind: "found",
      profile: {
        ...author,
        bio: typeof p.bio === "string" ? p.bio : "",
        bioEmojis,
        banned: p.banned === true,
        followerCount: n(p.follower_count),
        followingCount: n(p.following_count),
        videoCount: n(p.video_count),
        likeCount: n(p.like_count),
      },
      clips: readClips(listed),
      following: page.following === true,
      followsYou: page.follows_you === true,
      followsOn,
      mine,
      tab,
      tabsOn,
      mediaBase: mediaBase(),
      signedIn: user !== null,
    };
  } catch (error) {
    console.error("Failed to load profile:", error);
    return { kind: "missing" };
  }
});
