"use client";

import Link from "next/link";
import { isEmojiOnlyText, parseRichSegments, type EmojiDictionary } from "@/lib/rich/tokens";

export function RichText({
  text,
  emojiMap = {},
  linkHashtags = false,
  className = "",
  onVideo = false,
}: {
  text: string;
  emojiMap?: EmojiDictionary;
  linkHashtags?: boolean;
  className?: string;
  onVideo?: boolean;
}) {
  if (!text) return null;
  const segments = parseRichSegments(text, emojiMap, { linkHashtags });
  const large = isEmojiOnlyText(text, emojiMap);

  return (
    <span className={className}>
      {segments.map((seg, i) => {
        if (seg.kind === "text") {
          return <span key={i}>{seg.text}</span>;
        }
        if (seg.kind === "emoji") {
          return (
            // eslint-disable-next-line @next/next/no-img-element -- custom emojis live in app/R2 storage and may be animated GIFs
            <img
              key={i}
              src={seg.imageUrl}
              alt={`:${seg.shortcode}:`}
              title={`:${seg.shortcode}:`}
              loading="lazy"
              className={`inline-block shrink-0 object-contain align-[-0.24em] transition-transform duration-150 hover:scale-110 ${
                large ? "mx-0.5 h-7 w-7" : "mx-[1px] h-5 w-5"
              }`}
            />
          );
        }
        if (seg.kind === "gif") {
          return (
            <span key={i} className="my-1.5 block">
              {/* eslint-disable-next-line @next/next/no-img-element -- animated GifSnap embed */}
              <img
                src={seg.url}
                alt="GIF"
                loading="lazy"
                className={`max-h-[180px] max-w-[220px] rounded-xl border object-contain ${
                  onVideo ? "border-white/20 bg-black/40" : "border-divider bg-hover"
                }`}
              />
            </span>
          );
        }
        return (
          <Link
            key={i}
            href={`/tag/${seg.tag}`}
            className={
              onVideo
                ? "pointer-events-auto font-bold text-white transition-colors hover:text-[var(--brand)]"
                : "font-medium text-[var(--link)] hover:underline"
            }
          >
            #{seg.tag}
          </Link>
        );
      })}
    </span>
  );
}
