import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Avatar } from "@/components/Avatar";
import { FollowButton } from "@/components/FollowButton";
import { VerifiedIcon } from "@/components/icons";
import { getCurrentUser } from "@/lib/auth";
import { readCreators } from "@/lib/discover/types";
import { compactCount } from "@/lib/feed/format";
import { flagOn } from "@/lib/flags";
import { queryFollowList } from "@/src/db/queries.ts";

export const metadata = { title: "Followers | YapTok" };

async function People({ params }: { params: PageProps<"/u/[handle]/[list]">["params"] }) {
  await connection();
  const { handle, list } = await params;
  if ((list !== "followers" && list !== "following" && list !== "friends") || !/^[A-Za-z0-9_]{3,24}$/.test(handle)) notFound();
  const user = await getCurrentUser();
  const [data, followsOn] = await Promise.all([
    queryFollowList(user?.id ?? null, handle, list).catch(() => null) as Promise<{
      username?: string;
      people?: unknown;
    } | null>,
    flagOn("follows", user?.id ?? null),
  ]);
  if (!data?.username) notFound();
  const people = readCreators(data.people);
  const tab = (kind: string, label: string) => (
    <Link
      href={`/@${data.username}/${kind}`}
      prefetch={false}
      aria-current={list === kind ? "page" : undefined}
      className={`-mb-px border-b-2 px-4 py-2.5 text-[14px] font-medium ${list === kind ? "border-[var(--brand)] text-text" : "border-transparent text-text-2 hover:text-text"}`}
    >
      {label}
    </Link>
  );
  const emptyText =
    list === "followers"
      ? "No followers yet."
      : list === "friends"
        ? "No mutual friends yet."
        : "Not following anyone yet.";

  return (
    <div className="mx-auto max-w-[560px] px-4 py-6 sm:px-6" data-follow-list={list}>
      <Link href={`/@${data.username}`} className="text-[14px] text-text-2 hover:underline">
        Back to @{data.username}
      </Link>
      <nav aria-label="Lists" className="mt-3 flex border-b border-divider">
        {tab("followers", "Followers")}
        {tab("following", "Following")}
        {tab("friends", "Friends")}
      </nav>
      {people.length === 0 ? (
        <p className="mt-12 text-center text-[14px] text-text-2">{emptyText}</p>
      ) : (
        <ul className="mt-2 divide-y divide-divider">
          {people.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-hover">
              <Link href={`/@${p.username}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar name={p.displayName} url={p.avatarUrl} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-[15px] font-medium text-text">
                    <span className="truncate">{p.displayName}</span>
                    {p.verified && <VerifiedIcon className="h-4 w-4 shrink-0" />}
                  </span>
                  <span className="block truncate text-[13px] text-text-2">
                    @{p.username} · {compactCount(p.followerCount)} followers
                  </span>
                </span>
              </Link>
              {followsOn && !p.mine && (
                <FollowButton
                  targetId={p.id}
                  username={p.username}
                  initialFollowing={p.following === true}
                  followsYou={p.followsYou === true}
                  signedIn={user !== null}
                  next={`/@${data.username}/${list}`}
                  compact
                  className="shrink-0"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Who follows a creator, or who they follow, at /@username/followers and /@username/following. */
export default function FollowListPage({ params }: PageProps<"/u/[handle]/[list]">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-10 h-10 max-w-[528px] rounded-xl bg-skeleton" aria-hidden />}>
      <People params={params} />
    </Suspense>
  );
}
