"use client";

import { useState } from "react";
import { useFollow } from "@/components/feed/useSocial";
import { PlusIcon } from "@/components/icons";
import { followLabel } from "@/lib/social/follow";
import { useUi } from "@/lib/store/ui";

export function FollowButton({
  targetId,
  username,
  initialFollowing,
  followsYou = false,
  signedIn,
  next,
  compact = false,
  className = "",
  onChange,
}: {
  targetId: string;
  username: string;
  initialFollowing: boolean;
  followsYou?: boolean;
  signedIn: boolean;
  next: string;
  compact?: boolean;
  className?: string;
  onChange?: (following: boolean, followerCount?: number, followsYou?: boolean) => void;
}) {
  const propKey = `${initialFollowing}:${followsYou}`;
  const [override, setOverride] = useState<{ forProps: string; following: boolean; followsYou: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const toggleFollow = useFollow(signedIn, next);

  const active = override?.forProps === propKey ? override : null;
  const following = active ? active.following : initialFollowing;
  const theyFollow = active ? active.followsYou : followsYou;
  const label = followLabel(following, theyFollow);

  async function handleClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    let confirmedFollowsYou = theyFollow;
    const ok = await toggleFollow(targetId, following, (now, count, fy) => {
      const nextFollowsYou = typeof fy === "boolean" ? fy : theyFollow;
      confirmedFollowsYou = nextFollowsYou;
      setOverride({ forProps: propKey, following: now, followsYou: nextFollowsYou });
      onChange?.(now, count, fy);
    });
    setBusy(false);
    if (ok && !following && confirmedFollowsYou) {
      useUi.getState().showToast(`You and @${username} are now friends`);
    }
  }

  const base = following ? "btn-ghost" : "btn-primary";
  const size = compact ? "btn-sm min-w-[88px] !gap-1 !text-[12px]" : "min-w-[120px] !gap-1.5";

  return (
    <button
      type="button"
      data-follow
      data-follow-state={label.toLowerCase().replace(/\s+/g, "-")}
      aria-pressed={following}
      disabled={busy}
      onClick={(e) => void handleClick(e)}
      className={`${base} ${size} ${className}`.trim()}
    >
      {!following && <PlusIcon className="h-3.5 w-3.5 shrink-0" />}
      <span>{label}</span>
    </button>
  );
}
