import Link from "next/link";
import { PlayIcon } from "@/components/icons";
import { clipLength, compactCount } from "@/lib/feed/format";
import { clipSources, type Clip } from "@/lib/feed/types";
import { LazyGridVideoThumb } from "./LazyGridVideoThumb";

/**
 * A grid of clip covers (a profile, a hashtag page, search results). Each
 * opens the clip in the player. Uses a lazy throttled frame preview when a
 * clip does not have a generated thumbnail image yet.
 */
export function ClipGrid({ clips, mediaBase, note }: { clips: Clip[]; mediaBase: string | null; note?: (clip: Clip) => string | null }) {
  return (
    <ul className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2.5 lg:grid-cols-5" data-profile-grid data-clip-grid>
      {clips.map((clip, i) => {
        const { src, poster } = clipSources(clip, mediaBase);
        const label = note?.(clip) ?? null;
        return (
          <li key={clip.id} className="anim-fade-up" style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
            <Link
              href={`/v/${clip.id}`}
              className="group relative block aspect-[9/16] overflow-hidden rounded-xl border border-white/[0.06] bg-skeleton transition-all duration-200 hover:-translate-y-0.5 hover:border-white/20 hover:shadow-xl active:scale-[0.97]"
              aria-label={clip.caption || "Clip"}
            >
              {clip.mediaAvailable === false ? (
                <div className="grid h-full w-full place-items-center bg-[#141418] p-2 text-center text-[11px] font-medium text-white/60">
                  File missing
                </div>
              ) : poster && clip.status === "ready" ? (
                // eslint-disable-next-line @next/next/no-img-element -- covers come from the media bucket, whose address is only known at request time
                <img src={poster} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-105" />
              ) : src && clip.status === "ready" ? (
                <LazyGridVideoThumb src={src} />
              ) : null}
              <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/75 to-transparent" />
              <span className="over-video absolute bottom-1.5 left-2 flex items-center gap-1 text-[12px] font-semibold tabular-nums text-white transition-transform duration-200 group-hover:translate-x-0.5">
                <PlayIcon className="h-3.5 w-3.5" />
                {compactCount(clip.viewCount)}
              </span>
              {clip.durationS !== null && (
                <span className="over-video absolute bottom-1.5 right-2 text-[12px] font-medium tabular-nums text-white/90">{clipLength(clip.durationS)}</span>
              )}
              {(label || clip.mediaAvailable === false) && (
                <span className="pill absolute left-1.5 top-1.5 !bg-black/75 !text-white backdrop-blur-sm">
                  {clip.mediaAvailable === false ? "File missing" : label}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
