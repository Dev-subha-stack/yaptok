"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/Avatar";
import { FollowButton } from "@/components/FollowButton";
import { LogoMark, VerifiedIcon } from "@/components/icons";
import type { Creator } from "@/lib/discover/types";
import { compactCount } from "@/lib/feed/format";

export function FollowingEmpty({
  suggested,
  signedIn,
  followsOn,
}: {
  suggested: Creator[];
  signedIn: boolean;
  followsOn: boolean;
}) {
  const router = useRouter();
  const [followedIds, setFollowedIds] = useState<Record<string, boolean>>({});
  const followedCount = Object.values(followedIds).filter(Boolean).length;

  return (
    <div className="feed-stage flex items-center justify-center overflow-y-auto !bg-page px-4 py-20" data-feed-empty="following-empty">
      <div className="anim-fade-up w-full max-w-[440px] text-center">
        <LogoMark className="mx-auto h-14 w-14 opacity-90" />
        <h1 className="mt-4 text-[20px] font-semibold leading-7 text-text">Nothing here yet.</h1>
        <p className="mt-1.5 text-[14px] leading-5 text-text-2">
          Follow creators and their newest clips show up right here.
        </p>

        {suggested.length > 0 && (
          <div className="mt-6 text-left">
            <h2 className="mb-2.5 text-[13px] font-semibold uppercase tracking-wider text-text-2">
              {suggested.some((c) => c.followsYou) ? "Suggested & follow back" : "Creators to follow"}
            </h2>
            <ul className="card divide-y divide-divider overflow-hidden">
              {suggested.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-3.5 py-2.5">
                  <Link href={`/@${c.username}`} prefetch={false} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={c.displayName} url={c.avatarUrl} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-[14px] font-semibold text-text">
                        <span className="truncate">{c.displayName}</span>
                        {c.verified && <VerifiedIcon className="h-3.5 w-3.5 shrink-0" />}
                      </span>
                      <span className="flex items-center gap-1.5 text-[12px] text-text-2">
                        <span className="truncate">@{c.username}</span>
                        <span>·</span>
                        <span>{compactCount(c.followerCount)} followers</span>
                      </span>
                    </span>
                  </Link>
                  {followsOn && (
                    <FollowButton
                      targetId={c.id}
                      username={c.username}
                      initialFollowing={c.following === true}
                      followsYou={c.followsYou === true}
                      signedIn={signedIn}
                      next="/following"
                      compact
                      onChange={(now) => setFollowedIds((prev) => ({ ...prev, [c.id]: now }))}
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {followedCount > 0 && (
            <button type="button" onClick={() => router.refresh()} className="btn-primary">
              Load Following feed
            </button>
          )}
          <Link href="/" prefetch={false} className={followedCount > 0 ? "btn-ghost" : "btn-primary"}>
            Find creators in For You
          </Link>
        </div>
      </div>
    </div>
  );
}
