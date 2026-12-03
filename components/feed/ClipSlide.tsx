"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type Ref } from "react";
import { Avatar } from "@/components/Avatar";
import {
  BookmarkIcon,
  CheckIcon,
  CommentIcon,
  FlagIcon,
  HeartIcon,
  MoreIcon,
  MutedIcon,
  PlusIcon,
  ShareIcon,
  VerifiedIcon,
  VolumeIcon,
} from "@/components/icons";
import { compactCount, timeAgo } from "@/lib/feed/format";
import { clipSources, type Clip } from "@/lib/feed/types";
import { loginUrl } from "@/lib/social/client";
import { useFeed } from "@/lib/store/feed";
import { useFlag } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";
import { ClipPlayer, type ClipPlayerHandle } from "./ClipPlayer";
import { ClipMenu } from "./ClipMenu";
import { CommentsSheet } from "./CommentsSheet";
import { ReportSheet } from "./ReportSheet";
import { ShareSheet } from "./ShareSheet";
import { useFollow, useLike, useSave } from "./useSocial";

function RailButton({
  label,
  count,
  onClick,
  pressed,
  pulseKey,
  children,
  testId,
}: {
  label: string;
  count?: number;
  onClick: () => void;
  pressed?: boolean;
  pulseKey?: number;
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
            className="burst-ring pointer-events-none absolute left-1/2 top-1/2 h-11 w-11 rounded-full border-2 border-[var(--brand)]"
          />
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
  playerRef,
  onToggleMute,
}: {
  clip: Clip;
  mode: "active" | "preload" | "poster";
  muted: boolean;
  mediaBase: string | null;
  signedIn: boolean;
  playerRef?: Ref<ClipPlayerHandle>;
  onToggleMute: () => void;
}) {
  const router = useRouter();
  const { src, poster } = clipSources(clip, mediaBase);
  const sheet = useFeed((s) => s.sheet);
  const openSheet = useFeed((s) => s.openSheet);
  const likes = useFlag("likes");
  const comments = useFlag("comments");
  const follows = useFlag("follows");
  const share = useFlag("share");
  const saves = useFlag("saves");
  const reports = useFlag("reports");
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
  const [justFollowed, setJustFollowed] = useState(false);
  const prevLiked = useRef(clip.liked);

  useEffect(() => {
    if (clip.liked && !prevLiked.current) {
      setLikePulse((k) => k + 1);
    }
    prevLiked.current = clip.liked;
  }, [clip.liked]);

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
          src={src}
          poster={poster}
          mode={mode}
          muted={muted}
          cover={(clip.height ?? 16) >= (clip.width ?? 9)}
          gestures={gestures}
          scrub={scrub}
          ref={playerRef}
          onDoubleTap={likes ? () => !clip.liked && toggleLike(clip) : undefined}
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
          <div className="pointer-events-auto flex items-center gap-2">
            {profiles ? (
              <Link href={profileHref} className="transition-opacity hover:underline" tabIndex={active ? 0 : -1}>
                {name}
              </Link>
            ) : (
              name
            )}
            <span className="text-[13px] font-medium text-white/70">{timeAgo(clip.publishedAt ?? clip.createdAt)}</span>
          </div>
          {clip.caption && <p className="mt-1.5 line-clamp-2 whitespace-pre-line text-[14px] leading-5 text-white/95">{clip.caption}</p>}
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
          <div className="relative mb-1.5">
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
            {follows && !clip.mine && (!clip.following || justFollowed) && (
              <button
                type="button"
                aria-label={`Follow ${clip.author.displayName}`}
                data-rail="follow"
                onClick={() => {
                  setJustFollowed(true);
                  setTimeout(() => setJustFollowed(false), 950);
                  void toggleFollow(clip.author.id, clip.following, () => {});
                }}
                className="juicy-btn anim-pop absolute -bottom-2 left-1/2 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full bg-[var(--brand)] text-white shadow-[0_3px_10px_rgba(252,106,57,0.55)] hover:scale-110"
              >
                {justFollowed ? <CheckIcon className="h-3.5 w-3.5" /> : <PlusIcon className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>

          {likes && (
            <RailButton
              label={clip.liked ? "Unlike" : "Like"}
              pressed={clip.liked}
              count={clip.likeCount}
              pulseKey={likePulse}
              onClick={() => toggleLike(clip)}
              testId="like"
            >
              <HeartIcon
                key={clip.liked ? `liked-${likePulse}` : "unliked"}
                className={`h-6 w-6 transition-transform duration-200 ${
                  clip.liked ? "anim-pop text-[var(--brand)] drop-shadow-[0_0_10px_rgba(252,106,57,0.65)]" : "text-white"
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

          {reports && !clip.mine && (
            <RailButton
              label="Report"
              onClick={() => {
                if (!signedIn) return router.push(loginUrl(`/v/${clip.id}`));
                openSheet(sheet === "report" ? null : "report");
              }}
              testId="report"
            >
              <FlagIcon className="h-5 w-5" />
            </RailButton>
          )}

          <ClipMenu clip={clip} signedIn={signedIn}>
            <MoreIcon className="h-5 w-5" />
          </ClipMenu>

          <RailButton label={muted ? "Turn the sound on" : "Turn the sound off"} pressed={!muted} onClick={onToggleMute} testId="sound">
            {muted ? <MutedIcon className="h-5 w-5" /> : <VolumeIcon className="h-5 w-5" />}
          </RailButton>
        </div>

        {active && sheet === "comments" && <CommentsSheet clip={clip} signedIn={signedIn} />}
        {active && sheet === "share" && <ShareSheet clip={clip} signedIn={signedIn} />}
        {active && sheet === "report" && <ReportSheet target={{ type: "video", id: clip.id }} onClose={() => openSheet(null)} />}
      </div>
    </article>
  );
}
