"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type Ref } from "react";
import { Avatar } from "@/components/Avatar";
import {
  BookmarkIcon,
  CheckIcon,
  CommentIcon,
  HeartIcon,
  MoreIcon,
  MutedIcon,
  PlusIcon,
  ShareIcon,
  VerifiedIcon,
  VolumeIcon,
} from "@/components/icons";
import { compactCount, timeAgo } from "@/lib/feed/format";
import { RAIL_BURST_SPARKLES } from "@/lib/feed/like-burst";
import { clipSources, type Clip } from "@/lib/feed/types";
import { useFeed } from "@/lib/store/feed";
import { useFlag } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";
import { ClipPlayer, type ClipPlayerHandle } from "./ClipPlayer";
import { ClipMenu } from "./ClipMenu";
import { CommentsSheet } from "./CommentsSheet";
import { ReportSheet } from "./ReportSheet";
import { ShareSheet } from "./ShareSheet";
import { RichText } from "@/components/rich/RichText";
import { useFollow, useLike, useSave } from "./useSocial";

function RailButton({
  label,
  count,
  onClick,
  pressed,
  pulseKey,
  sparkles = false,
  children,
  testId,
}: {
  label: string;
  count?: number;
  onClick: () => void;
  pressed?: boolean;
  pulseKey?: number;
  sparkles?: boolean;
  children: React.ReactNode;
  testId: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      data-rail={testId}
      className="group flex flex-col items-center gap-1"
    >
      <span className="juicy-btn relative grid h-11 w-11 place-items-center rounded-full border border-white/10 bg-black/45 backdrop-blur-md transition-all duration-200 group-hover:scale-110 group-hover:border-white/25 group-hover:bg-black/65 group-active:scale-90">
        {pulseKey ? (
          <span
            key={pulseKey}
            aria-hidden
            className="pointer-events-none absolute inset-0"
            data-rail-sparkles={sparkles ? "true" : undefined}
          >
            <span className="burst-ring absolute left-1/2 top-1/2 h-11 w-11 rounded-full border-2 border-[#ff3b7f]" />
            {sparkles &&
              RAIL_BURST_SPARKLES.map((sp) => (
                <span
                  key={sp.id}
                  className="sparkle-burst absolute left-1/2 top-1/2"
                  style={{
                    width: `${sp.size}px`,
                    height: `${sp.size}px`,
                    color: sp.color,
                    ["--sx" as string]: `${sp.dx}px`,
                    ["--sy" as string]: `${sp.dy}px`,
                    ["--sparkle-delay" as string]: `${sp.delayMs}ms`,
                  }}
                >
                  {sp.shape === "star" ? (
                    <svg viewBox="0 0 12 12" className="h-full w-full fill-current">
                      <path d="M6 0 7.5 4.5 12 6 7.5 7.5 6 12 4.5 7.5 0 6 4.5 4.5Z" />
                    </svg>
                  ) : (
                    <span className="block h-full w-full rounded-full bg-current shadow-[0_0_6px_currentColor]" />
                  )}
                </span>
              ))}
          </span>
        ) : null}
        {children}
      </span>
      {count !== undefined && (
        <span className="over-video text-[12px] font-semibold leading-none tabular-nums text-white">{compactCount(count)}</span>
      )}
    </button>
  );
}

/**
 * One clip in the feed: centered rounded 9:16 video card with overlaid
 * dark-glass action rail on the right and creator/caption metadata on the bottom left.
 */
export function ClipSlide({
  clip,
  mode,
  muted,
  mediaBase,
  signedIn,
  followsOn = false,
  playerRef,
  onToggleMute,
}: {
  clip: Clip;
  mode: "active" | "preload" | "poster";
  muted: boolean;
  mediaBase: string | null;
  signedIn: boolean;
  followsOn?: boolean;
  playerRef?: Ref<ClipPlayerHandle>;
  onToggleMute: () => void;
}) {
  const { src, poster } = clipSources(clip, mediaBase);
  const sheet = useFeed((s) => s.sheet);
  const openSheet = useFeed((s) => s.openSheet);
  const likes = useFlag("likes");
  const comments = useFlag("comments");
  const followsFlag = useFlag("follows");
  const follows = followsFlag || followsOn;
  const share = useFlag("share");
  const saves = useFlag("saves");
  const profiles = useFlag("profiles");
  const hashtagPages = useFlag("hashtags");
  const gestures = useFlag("gestures");
  const scrub = useFlag("scrub");
  const toggleLike = useLike(signedIn);
  const toggleSave = useSave(signedIn);
  const soundBlocked = useUi((s) => s.soundBlocked);
  const toggleFollow = useFollow(signedIn, `/v/${clip.id}`);
  const active = mode === "active";
  const profileHref = `/@${clip.author.username}`;

  const [likePulse, setLikePulse] = useState(0);
  const [followBadge, setFollowBadge] = useState<"idle" | "check" | "hiding">("idle");
  const followTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const followFadeRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (followTimerRef.current) clearTimeout(followTimerRef.current);
      if (followFadeRef.current) clearTimeout(followFadeRef.current);
    };
  }, []);

  const name = (
    <span className="flex items-center gap-1 text-[15px] font-bold leading-5">
      @{clip.author.username}
      {clip.author.verified && <VerifiedIcon className="h-4 w-4" />}
    </span>
  );

  return (
    <article className="flex h-full items-center justify-center" data-clip={clip.id} data-clip-mode={mode}>
      <div className="relative h-full w-full overflow-hidden bg-black desk:my-5 desk:aspect-[9/16] desk:h-[calc(100%-40px)] desk:w-auto desk:max-w-[calc(100%-96px)] desk:rounded-[20px] desk:shadow-[0_24px_70px_rgba(0,0,0,0.85)] desk:ring-1 desk:ring-white/[0.08]">
        <ClipPlayer
          src={clip.mediaAvailable === false ? null : src}
          poster={poster}
          mode={mode}
          muted={muted}
          cover={(clip.height ?? 16) >= (clip.width ?? 9)}
          gestures={gestures}
          scrub={scrub}
          mediaMissing={clip.mediaAvailable === false}
          mine={clip.mine}
          ref={playerRef}
          onDoubleTap={
            likes
              ? () => {
                  setLikePulse((k) => k + 1);
                  if (!clip.liked) toggleLike(clip);
                }
              : undefined
          }
          onSoundBlocked={soundBlocked}
        />

        {/* Soft bottom gradient scrim so overlaid metadata stays crisp over bright footage. */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />

        {clip.status !== "ready" && (
          <p className="absolute left-3 top-3 rounded-full border border-white/10 bg-black/65 px-3 py-1 text-[12px] font-medium text-white backdrop-blur-md">
            {clip.status === "failed" ? "This clip failed to process" : "Still processing. Only you can see this."}
          </p>
        )}
        {clip.removed && (
          <p className="absolute left-3 top-3 rounded-full bg-[#c62828] px-3 py-1 text-[12px] font-medium text-white">
            Removed by a moderator. Only you can see this.
          </p>
        )}

        {/* Bottom-left metadata overlay */}
        <div className="over-video pointer-events-none absolute bottom-0 left-0 right-[74px] p-4 pb-5 text-white">
          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            {profiles ? (
              <Link href={profileHref} className="transition-opacity hover:underline" tabIndex={active ? 0 : -1}>
                {name}
              </Link>
            ) : (
              name
            )}
            {!clip.mine && clip.followsYou && (
              <span className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-medium text-white/95 backdrop-blur-sm">
                {clip.following ? "Friends" : "Follows you"}
              </span>
            )}
            <span className="text-[13px] font-medium text-white/70">{timeAgo(clip.publishedAt ?? clip.createdAt)}</span>
          </div>
          {clip.caption && (
            <p className="mt-1.5 line-clamp-2 whitespace-pre-line text-[14px] leading-5 text-white/95">
              <RichText text={clip.caption} emojiMap={clip.emojiMap} linkHashtags={hashtagPages} onVideo />
            </p>
          )}
          {clip.hashtags.length > 0 && (
            <p className="pointer-events-auto mt-1.5 line-clamp-1 text-[14px] font-bold leading-5">
              {clip.hashtags.map((t) =>
                hashtagPages ? (
                  <Link key={t} href={`/tag/${t}`} className="mr-2 transition-colors hover:text-[var(--brand)]" tabIndex={active ? 0 : -1}>
                    #{t}
                  </Link>
                ) : (
                  <span key={t} className="mr-2">
                    #{t}
                  </span>
                ),
              )}
            </p>
          )}
        </div>

        {/* Right overlaid glass action rail */}
        <div className="absolute bottom-5 right-3 z-10 flex flex-col items-center gap-3.5 text-white" data-rail-root>
          <div className="relative mb-2">
            {profiles ? (
              <Link
                href={profileHref}
                aria-label={`${clip.author.displayName}'s profile`}
                tabIndex={active ? 0 : -1}
                className="block rounded-full ring-2 ring-white/95 transition-transform duration-200 hover:scale-105 active:scale-95"
              >
                <Avatar name={clip.author.displayName} url={clip.author.avatarUrl} size={44} />
              </Link>
            ) : (
              <span className="block rounded-full ring-2 ring-white/95">
                <Avatar name={clip.author.displayName} url={clip.author.avatarUrl} size={44} />
              </span>
            )}
            {follows && !clip.mine && (!clip.following || followBadge !== "idle") && (
              <button
                type="button"
                aria-label={clip.followsYou ? `Follow ${clip.author.displayName} back` : `Follow ${clip.author.displayName}`}
                title={clip.followsYou ? "Follow back" : "Follow"}
                data-rail="follow"
                disabled={followBadge !== "idle"}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={async (e) => {
                  e.stopPropagation();
                  if (followBadge !== "idle") return;
                  if (signedIn) {
                    if (followTimerRef.current) clearTimeout(followTimerRef.current);
                    if (followFadeRef.current) clearTimeout(followFadeRef.current);
                    setFollowBadge("check");
                    followFadeRef.current = setTimeout(() => setFollowBadge("hiding"), 650);
                    followTimerRef.current = setTimeout(() => setFollowBadge("idle"), 900);
                  }
                  let mutual = clip.followsYou === true;
                  const ok = await toggleFollow(clip.author.id, clip.following, (now, _count, fy) => {
                    if (typeof fy === "boolean") mutual = fy;
                    if (!now && signedIn) {
                      if (followTimerRef.current) clearTimeout(followTimerRef.current);
                      if (followFadeRef.current) clearTimeout(followFadeRef.current);
                      setFollowBadge("idle");
                    }
                  });
                  if (!ok) {
                    if (followTimerRef.current) clearTimeout(followTimerRef.current);
                    if (followFadeRef.current) clearTimeout(followFadeRef.current);
                    setFollowBadge("idle");
                    return;
                  }
                  useUi
                    .getState()
                    .showToast(
                      mutual ? `You and @${clip.author.username} are now friends` : `Following @${clip.author.username}`,
                    );
                }}
                className={`juicy-btn anim-pop absolute -bottom-2.5 left-1/2 z-20 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full ring-2 ring-[#070707] shadow-[0_3px_10px_rgba(252,106,57,0.65)] transition-all duration-200 ${
                  followBadge === "hiding"
                    ? "scale-0 opacity-0 bg-white text-[var(--brand)]"
                    : followBadge === "check"
                      ? "scale-105 bg-white text-[var(--brand)]"
                      : "bg-[var(--brand)] text-white hover:scale-110"
                }`}
              >
                {followBadge !== "idle" ? <CheckIcon className="h-3.5 w-3.5" /> : <PlusIcon className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>

          {likes && (
            <RailButton
              label={clip.liked ? "Unlike" : "Like"}
              pressed={clip.liked}
              count={clip.likeCount}
              pulseKey={likePulse}
              sparkles
              onClick={() => {
                if (!clip.liked) setLikePulse((k) => k + 1);
                toggleLike(clip);
              }}
              testId="like"
            >
              <HeartIcon
                key={clip.liked ? `liked-${likePulse}` : "unliked"}
                gradient={clip.liked}
                className={`h-6 w-6 transition-transform duration-200 ${
                  clip.liked ? "anim-pop drop-shadow-[0_0_12px_rgba(255,46,99,0.75)]" : "text-white"
                }`}
              />
            </RailButton>
          )}

          {comments && (
            <RailButton label="Comments" count={clip.commentCount} onClick={() => openSheet(sheet === "comments" ? null : "comments")} testId="comments">
              <CommentIcon className="h-6 w-6" />
            </RailButton>
          )}

          {saves && (
            <RailButton label={clip.saved ? "Remove from saved" : "Save"} pressed={clip.saved} count={clip.saveCount} onClick={() => toggleSave(clip)} testId="save">
              <BookmarkIcon className={`h-5 w-5 transition-transform duration-200 ${clip.saved ? "anim-pop text-[var(--brand)]" : "text-white"}`} />
            </RailButton>
          )}

          {share && (
            <RailButton
              label="Share"
              count={clip.shareCount > 0 ? clip.shareCount : undefined}
              onClick={() => openSheet(sheet === "share" ? null : "share")}
              testId="share"
            >
              <ShareIcon className="h-6 w-6" />
            </RailButton>
          )}

          <ClipMenu clip={clip} signedIn={signedIn}>
            <MoreIcon className="h-5 w-5" />
          </ClipMenu>

          <RailButton label={muted ? "Turn the sound on" : "Turn the sound off"} pressed={!muted} onClick={onToggleMute} testId="sound">
            {muted ? <MutedIcon className="h-5 w-5" /> : <VolumeIcon className="h-5 w-5" />}
          </RailButton>
        </div>

        {active && sheet === "comments" && <CommentsSheet clip={clip} signedIn={signedIn} followsOn={follows} />}
        {active && sheet === "share" && <ShareSheet clip={clip} signedIn={signedIn} />}
        {active && sheet === "report" && <ReportSheet target={{ type: "video", id: clip.id }} onClose={() => openSheet(null)} />}
      </div>
    </article>
  );
}
