"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { ChartIcon, ClipIcon, PlayIcon, SearchIcon, UploadIcon, UserIcon, VerifiedIcon } from "@/components/icons";
import { clipLength, compactCount } from "@/lib/feed/format";
import { clipSources, type ClipStatus } from "@/lib/feed/types";
import {
  formatDelta,
  formatPercent,
  studioDayLabel,
  studioNiceMax,
  type StudioAnalytics,
  type StudioDayMetric,
  type StudioRangeDays,
  type StudioVideoMetric,
} from "@/lib/studio/types";

type EngagementMetric = "all" | "likes" | "comments" | "saves" | "follows";
type VisibilityFilter = "all" | "public" | "private";
type SortKey = "viewCount" | "periodViews" | "likeCount" | "commentCount" | "shareCount" | "saveCount" | "engagementRate" | "publishedAt";

const RANGES: StudioRangeDays[] = [7, 14, 30, 90];

const ENGAGEMENT_COLORS: Record<Exclude<EngagementMetric, "all">, { label: string; color: string }> = {
  likes: { label: "Likes", color: "var(--brand)" },
  comments: { label: "Comments", color: "#38bdf8" },
  saves: { label: "Saves", color: "#fbbf24" },
  follows: { label: "New followers", color: "#4ade80" },
};

function formatDateShort(iso: string | null): string {
  if (!iso) return "Draft";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Draft";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function deltaToneClass(tone: "up" | "down" | "flat"): string {
  if (tone === "up") return "text-ok";
  if (tone === "down") return "text-error";
  return "text-text-3";
}

function KpiTile({
  label,
  value,
  subtext,
  deltaText,
  deltaTone = "flat",
  delay = 0,
}: {
  label: string;
  value: string;
  subtext: string;
  deltaText?: string;
  deltaTone?: "up" | "down" | "flat";
  delay?: number;
}) {
  return (
    <div
      className="card anim-fade-up flex flex-col justify-between px-4 py-3.5 hover:border-[var(--nav-active-border)]"
      style={{ animationDelay: `${delay}ms` }}
      data-studio-kpi={label}
    >
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] font-medium uppercase tracking-[0.04em] text-text-3">{label}</p>
        {deltaText && <span className={`text-[12px] font-medium tabular-nums ${deltaToneClass(deltaTone)}`}>{deltaText}</span>}
      </div>
      <p className="mt-1.5 text-[28px] font-bold leading-8 tracking-tight tabular-nums text-text">{value}</p>
      <p className="mt-1 text-[12px] tabular-nums text-text-2">{subtext}</p>
    </div>
  );
}

const CHART_W = 620;
const CHART_H = 216;
const CHART_PAD = { top: 16, right: 12, bottom: 26, left: 40 };

function ViewsTrendChart({ days, totalViews }: { days: StudioDayMetric[]; totalViews: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const values = days.map((d) => d.views);
  const max = studioNiceMax(values);
  const plotW = CHART_W - CHART_PAD.left - CHART_PAD.right;
  const plotH = CHART_H - CHART_PAD.top - CHART_PAD.bottom;
  const stepX = days.length > 1 ? plotW / (days.length - 1) : plotW;
  const slotW = plotW / Math.max(1, days.length);

  const points = days.map((d, i) => {
    const x = days.length > 1 ? CHART_PAD.left + stepX * i : CHART_PAD.left + plotW / 2;
    const y = CHART_PAD.top + plotH - (d.views / max) * plotH;
    return { x, y, d };
  });

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const baselineY = CHART_PAD.top + plotH;
  const areaPath =
    points.length > 0
      ? `${linePath} L${points[points.length - 1].x.toFixed(1)},${baselineY} L${points[0].x.toFixed(1)},${baselineY} Z`
      : "";

  const activeIndex = hover;
  const activePoint = activeIndex !== null ? points[activeIndex] : null;

  let peakDay: StudioDayMetric | null = null;
  for (const d of days) {
    if (!peakDay || d.views > peakDay.views) peakDay = d;
  }
  const avgPerDay = days.length > 0 ? Math.round(totalViews / days.length) : 0;

  return (
    <figure className="card anim-fade-up p-4 sm:p-5" style={{ animationDelay: "120ms" }} data-studio-views-chart>
      <figcaption className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-text">Daily views</h2>
          <p className="text-[12px] tabular-nums text-text-2">
            {totalViews.toLocaleString("en-US")} views over {days.length} days ({avgPerDay.toLocaleString("en-US")}/day avg)
          </p>
        </div>
        <span className="text-[13px] font-medium tabular-nums text-text" aria-live="polite">
          {activePoint
            ? `${studioDayLabel(activePoint.d.day)}: ${activePoint.d.views.toLocaleString("en-US")} views`
            : peakDay && peakDay.views > 0
              ? `Peak ${studioDayLabel(peakDay.day)}: ${peakDay.views.toLocaleString("en-US")}`
              : "No views recorded yet"}
        </span>
      </figcaption>

      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        className="mt-3 w-full select-none"
        role="img"
        aria-label={`Daily views over ${days.length} days, ${totalViews} total`}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="studioViewsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--brand)" stopOpacity="0.34" />
            <stop offset="100%" stopColor="var(--brand)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const yVal = CHART_PAD.top + plotH - f * plotH;
          return (
            <g key={f}>
              <line x1={CHART_PAD.left} x2={CHART_W - CHART_PAD.right} y1={yVal} y2={yVal} stroke="var(--divider)" strokeWidth="1" />
              {(f === 0 || f === 0.5 || f === 1) && (
                <text x={CHART_PAD.left - 8} y={yVal + 4} textAnchor="end" fontSize="11" className="tabular-nums" fill="var(--text-3)">
                  {compactCount(Math.round(max * f))}
                </text>
              )}
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#studioViewsFill)" />}
        {linePath && <path d={linePath} fill="none" stroke="var(--brand)" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />}

        {activePoint && (
          <g>
            <line
              x1={activePoint.x}
              x2={activePoint.x}
              y1={CHART_PAD.top}
              y2={baselineY}
              stroke="var(--nav-active-border)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <circle cx={activePoint.x} cy={activePoint.y} r="5" fill="var(--brand)" stroke="var(--surface)" strokeWidth="2" />
          </g>
        )}

        {points.map((p, i) => {
          const showLabel = i === 0 || i === points.length - 1 || i === Math.floor(points.length / 2);
          return (
            <g key={p.d.day}>
              {showLabel && (
                <text x={p.x} y={CHART_H - 6} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} fontSize="11" fill="var(--text-3)">
                  {studioDayLabel(p.d.day)}
                </text>
              )}
              <rect
                x={CHART_PAD.left + slotW * i}
                y={CHART_PAD.top}
                width={slotW}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${studioDayLabel(p.d.day)}: ${p.d.views} views`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function EngagementActivityChart({ days }: { days: StudioDayMetric[] }) {
  const [series, setSeries] = useState<EngagementMetric>("all");
  const [hover, setHover] = useState<number | null>(null);

  const dayTotal = (d: StudioDayMetric) => {
    if (series === "likes") return d.likes;
    if (series === "comments") return d.comments;
    if (series === "saves") return d.saves;
    if (series === "follows") return d.follows;
    return d.likes + d.comments + d.saves + d.follows;
  };

  const totals = useMemo(() => {
    return days.reduce(
      (acc, d) => ({
        likes: acc.likes + d.likes,
        comments: acc.comments + d.comments,
        saves: acc.saves + d.saves,
        follows: acc.follows + d.follows,
      }),
      { likes: 0, comments: 0, saves: 0, follows: 0 },
    );
  }, [days]);

  const max = studioNiceMax(days.map(dayTotal));
  const plotW = CHART_W - CHART_PAD.left - CHART_PAD.right;
  const plotH = CHART_H - CHART_PAD.top - CHART_PAD.bottom;
  const slotW = plotW / Math.max(1, days.length);
  const barW = Math.min(20, Math.max(3, slotW - 2));
  const baselineY = CHART_PAD.top + plotH;
  const activeDay = hover !== null ? days[hover] : null;

  return (
    <figure className="card anim-fade-up p-4 sm:p-5" style={{ animationDelay: "160ms" }} data-studio-engagement-chart>
      <figcaption className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[15px] font-semibold text-text">Audience & engagement activity</h2>
          <p className="text-[12px] tabular-nums text-text-2" aria-live="polite">
            {activeDay
              ? `${studioDayLabel(activeDay.day)}: ${activeDay.likes} likes · ${activeDay.comments} comments · ${activeDay.saves} saves · ${activeDay.follows} follows`
              : `${totals.likes} likes · ${totals.comments} comments · ${totals.saves} saves · ${totals.follows} new followers`}
          </p>
        </div>

        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter engagement metric">
          {(
            [
              ["all", "All"],
              ["likes", "Likes"],
              ["comments", "Comments"],
              ["saves", "Saves"],
              ["follows", "Followers"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSeries(key)}
              aria-pressed={series === key}
              className={`juicy-btn rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                series === key
                  ? "border-[var(--nav-active-border)] bg-hover text-text"
                  : "border-transparent text-text-3 hover:bg-hover hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </figcaption>

      <svg
        viewBox={`0 0 ${CHART_W} ${CHART_H}`}
        className="mt-3 w-full select-none"
        role="img"
        aria-label="Daily engagement and follower activity"
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.5, 1].map((f) => {
          const yVal = CHART_PAD.top + plotH - f * plotH;
          return (
            <g key={f}>
              <line x1={CHART_PAD.left} x2={CHART_W - CHART_PAD.right} y1={yVal} y2={yVal} stroke="var(--divider)" strokeWidth="1" />
              <text x={CHART_PAD.left - 8} y={yVal + 4} textAnchor="end" fontSize="11" className="tabular-nums" fill="var(--text-3)">
                {compactCount(Math.round(max * f))}
              </text>
            </g>
          );
        })}

        {days.map((d, i) => {
          const x = CHART_PAD.left + slotW * i + (slotW - barW) / 2;
          const segments: { val: number; color: string }[] =
            series === "all"
              ? [
                  { val: d.likes, color: ENGAGEMENT_COLORS.likes.color },
                  { val: d.comments, color: ENGAGEMENT_COLORS.comments.color },
                  { val: d.saves, color: ENGAGEMENT_COLORS.saves.color },
                  { val: d.follows, color: ENGAGEMENT_COLORS.follows.color },
                ]
              : [{ val: dayTotal(d), color: ENGAGEMENT_COLORS[series].color }];

          let currentY = baselineY;
          const showLabel = i === 0 || i === days.length - 1 || i === Math.floor(days.length / 2);

          return (
            <g key={d.day} opacity={hover === null || hover === i ? 1 : 0.45}>
              {segments.map((seg, si) => {
                if (seg.val <= 0) return null;
                const h = Math.max(2, (seg.val / max) * plotH);
                currentY -= h;
                return <rect key={si} x={x} y={currentY} width={barW} height={h} rx={Math.min(2, barW / 2)} fill={seg.color} />;
              })}
              {showLabel && (
                <text
                  x={x + barW / 2}
                  y={CHART_H - 6}
                  textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}
                  fontSize="11"
                  fill="var(--text-3)"
                >
                  {studioDayLabel(d.day)}
                </text>
              )}
              <rect
                x={CHART_PAD.left + slotW * i}
                y={CHART_PAD.top}
                width={slotW}
                height={plotH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${studioDayLabel(d.day)}: ${dayTotal(d)} interactions`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            </g>
          );
        })}
      </svg>

      {series === "all" && (
        <div className="mt-1 flex flex-wrap items-center gap-4 border-t border-divider pt-2.5 text-[11px] text-text-2">
          {(Object.entries(ENGAGEMENT_COLORS) as [Exclude<EngagementMetric, "all">, { label: string; color: string }][]).map(([key, info]) => (
            <span key={key} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: info.color }} aria-hidden />
              <span>{info.label}</span>
            </span>
          ))}
        </div>
      )}
    </figure>
  );
}

function ClipSpotlight({
  video,
  mediaBase,
  channelAvgViews,
  channelAvgEng,
  days,
}: {
  video: StudioVideoMetric;
  mediaBase: string | null;
  channelAvgViews: number;
  channelAvgEng: number;
  days: StudioRangeDays;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const { src, poster } = clipSources(
    {
      id: video.id,
      hlsKey: video.hlsKey,
      thumbnailUrl: video.thumbnailUrl,
      status: video.status as ClipStatus,
    },
    mediaBase,
  );

  const values = video.dailyViews.map((d) => d.views);
  const max = studioNiceMax(values);
  const w = 440;
  const h = 116;
  const pad = { top: 10, right: 6, bottom: 20, left: 30 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  const slot = plotW / Math.max(1, video.dailyViews.length);
  const barW = Math.min(16, Math.max(2.5, slot - 2));

  const viewsVsAvg =
    channelAvgViews > 0 ? Math.round(((video.viewCount - channelAvgViews) / channelAvgViews) * 100) : null;
  const engDiffPts = (video.engagementRate - channelAvgEng) * 100;
  const hoveredDay = hover !== null ? video.dailyViews[hover] : null;

  return (
    <section className="card anim-fade-up p-4 sm:p-5" style={{ animationDelay: "200ms" }} data-studio-spotlight>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-divider pb-3">
        <div>
          <h2 className="text-[15px] font-semibold text-text">Clip deep dive</h2>
          <p className="text-[12px] text-text-2">Select any clip in the table below to inspect its performance curve.</p>
        </div>
        <Link href={`/v/${video.id}`} className="btn-ghost btn-sm juicy-btn whitespace-nowrap">
          Watch clip
        </Link>
      </div>

      <div className="mt-4 flex flex-col gap-5 sm:flex-row">
        <Link
          href={`/v/${video.id}`}
          className="group relative mx-auto aspect-[9/16] w-28 shrink-0 overflow-hidden rounded-xl border border-divider bg-skeleton sm:mx-0"
          aria-label={video.caption || "Selected clip"}
        >
          {poster && video.status === "ready" ? (
            // eslint-disable-next-line @next/next/no-img-element -- external or dynamic media origin
            <img src={poster} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
          ) : src && video.status === "ready" ? (
            <video src={`${src}#t=0.5`} muted playsInline preload="metadata" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
          ) : (
            <div className="grid h-full w-full place-items-center text-text-3">
              <ClipIcon className="h-7 w-7" />
            </div>
          )}
          <span className="over-video absolute bottom-1.5 left-1.5 flex items-center gap-1 text-[11px] font-semibold tabular-nums text-white">
            <PlayIcon className="h-3 w-3" />
            {compactCount(video.viewCount)}
          </span>
        </Link>

        <div className="min-w-0 flex-1 space-y-4">
          <div>
            <p className="line-clamp-2 text-[15px] font-semibold leading-5 text-text">{video.caption || "Untitled clip"}</p>
            <p className="mt-1 text-[12px] text-text-2">
              {video.visibility === "private" ? "Private" : "Public"} · {video.status}
              {video.durationS !== null ? ` · ${clipLength(video.durationS)}` : ""} · {formatDateShort(video.publishedAt ?? video.createdAt)}
            </p>
            {video.hashtags.length > 0 && (
              <p className="mt-1 truncate text-[12px] text-link">
                {video.hashtags.map((t) => `#${t}`).join(" ")}
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-x-4 gap-y-3 border-y border-divider py-3 sm:grid-cols-6">
            <div>
              <p className="text-[11px] text-text-3">All-time views</p>
              <p className="text-[16px] font-bold tabular-nums text-text">{video.viewCount.toLocaleString("en-US")}</p>
              {viewsVsAvg !== null && (
                <p className={`text-[11px] tabular-nums ${viewsVsAvg >= 0 ? "text-ok" : "text-text-3"}`}>
                  {viewsVsAvg >= 0 ? `+${viewsVsAvg}%` : `${viewsVsAvg}%`} vs avg
                </p>
              )}
            </div>
            <div>
              <p className="text-[11px] text-text-3">{days}d views</p>
              <p className="text-[16px] font-bold tabular-nums text-text">{video.periodViews.toLocaleString("en-US")}</p>
            </div>
            <div>
              <p className="text-[11px] text-text-3">Likes</p>
              <p className="text-[16px] font-bold tabular-nums text-text">{video.likeCount.toLocaleString("en-US")}</p>
            </div>
            <div>
              <p className="text-[11px] text-text-3">Comments</p>
              <p className="text-[16px] font-bold tabular-nums text-text">{video.commentCount.toLocaleString("en-US")}</p>
            </div>
            <div>
              <p className="text-[11px] text-text-3">Saves</p>
              <p className="text-[16px] font-bold tabular-nums text-text">{video.saveCount.toLocaleString("en-US")}</p>
            </div>
            <div>
              <p className="text-[11px] text-text-3">Eng. rate</p>
              <p className="text-[16px] font-bold tabular-nums text-text">{formatPercent(video.engagementRate)}</p>
              {channelAvgEng > 0 && (
                <p className={`text-[11px] tabular-nums ${engDiffPts >= 0 ? "text-ok" : "text-text-3"}`}>
                  {engDiffPts >= 0 ? `+${engDiffPts.toFixed(1)}` : engDiffPts.toFixed(1)} pts
                </p>
              )}
            </div>
          </div>

          <div>
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="font-medium text-text-2">Daily views ({days}d)</span>
              <span className="tabular-nums text-text" aria-live="polite">
                {hoveredDay ? `${studioDayLabel(hoveredDay.day)}: ${hoveredDay.views.toLocaleString("en-US")} views` : `${video.periodViews.toLocaleString("en-US")} in window`}
              </span>
            </div>
            <svg viewBox={`0 0 ${w} ${h}`} className="mt-1.5 w-full select-none" onMouseLeave={() => setHover(null)}>
              {[0, 0.5, 1].map((f) => {
                const y = pad.top + plotH - f * plotH;
                return (
                  <g key={f}>
                    <line x1={pad.left} x2={w - pad.right} y1={y} y2={y} stroke="var(--divider)" strokeWidth="1" />
                    <text x={pad.left - 5} y={y + 3.5} textAnchor="end" fontSize="10" className="tabular-nums" fill="var(--text-3)">
                      {compactCount(Math.round(max * f))}
                    </text>
                  </g>
                );
              })}
              {video.dailyViews.map((d, i) => {
                const x = pad.left + slot * i + (slot - barW) / 2;
                const bh = d.views > 0 ? Math.max(2, (d.views / max) * plotH) : 0;
                const y = pad.top + plotH - bh;
                const showLabel = i === 0 || i === video.dailyViews.length - 1;
                return (
                  <g key={d.day}>
                    {bh > 0 && (
                      <rect
                        x={x}
                        y={y}
                        width={barW}
                        height={bh}
                        rx={Math.min(2.5, barW / 2)}
                        fill="var(--brand)"
                        opacity={hover === null || hover === i ? 1 : 0.45}
                      />
                    )}
                    {showLabel && (
                      <text x={x + barW / 2} y={h - 4} textAnchor={i === 0 ? "start" : "end"} fontSize="10" fill="var(--text-3)">
                        {studioDayLabel(d.day)}
                      </text>
                    )}
                    <rect
                      x={pad.left + slot * i}
                      y={pad.top}
                      width={slot}
                      height={plotH}
                      fill="transparent"
                      tabIndex={0}
                      onMouseEnter={() => setHover(i)}
                      onFocus={() => setHover(i)}
                      onBlur={() => setHover(null)}
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </section>
  );
}

export function StudioView({ analytics, mediaBase }: { analytics: StudioAnalytics; mediaBase: string | null }) {
  const { profile, totals, period, daily, videos, hashtags, days } = analytics;
  const [selectedId, setSelectedId] = useState<string>(() => videos[0]?.id ?? "");
  const [query, setQuery] = useState("");
  const [visibility, setVisibility] = useState<VisibilityFilter>("all");
  const [sortBy, setSortBy] = useState<SortKey>("viewCount");
  const [sortDesc, setSortDesc] = useState(true);

  const selectedVideo = useMemo(
    () => videos.find((v) => v.id === selectedId) ?? videos[0] ?? null,
    [videos, selectedId],
  );

  const filteredVideos = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = videos.filter((v) => {
      if (visibility !== "all" && v.visibility !== visibility) return false;
      if (!q) return true;
      const hay = `${v.caption} ${v.hashtags.map((t) => `#${t}`).join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
    return [...list].sort((a, b) => {
      const valA = sortBy === "publishedAt" ? new Date(a.publishedAt ?? a.createdAt).getTime() : a[sortBy];
      const valB = sortBy === "publishedAt" ? new Date(b.publishedAt ?? b.createdAt).getTime() : b[sortBy];
      return sortDesc ? valB - valA : valA - valB;
    });
  }, [videos, query, visibility, sortBy, sortDesc]);

  function handleSort(key: SortKey) {
    if (sortBy === key) {
      setSortDesc((d) => !d);
    } else {
      setSortBy(key);
      setSortDesc(true);
    }
  }

  function exportCsv() {
    const escapeCsv = (s: string) => `"${s.replaceAll('"', '""')}"`;
    const headers = [
      "id",
      "caption",
      "hashtags",
      "visibility",
      "status",
      "duration_s",
      "views",
      `views_${days}d`,
      "likes",
      "comments",
      "shares",
      "saves",
      "engagement_rate",
      "published_at",
    ];
    const rows = filteredVideos.map((v) =>
      [
        v.id,
        escapeCsv(v.caption),
        escapeCsv(v.hashtags.join(" ")),
        v.visibility,
        v.status,
        v.durationS ?? "",
        v.viewCount,
        v.periodViews,
        v.likeCount,
        v.commentCount,
        v.shareCount,
        v.saveCount,
        formatPercent(v.engagementRate),
        v.publishedAt ?? v.createdAt,
      ].join(","),
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `yaptok-${profile.username}-studio-${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const viewsDelta = formatDelta(period.views, period.prevViews, `in ${days}d`);
  const followsDelta = formatDelta(period.follows, period.prevFollows, `in ${days}d`);
  const interactionsInPeriod = period.likes + period.comments + period.saves;
  const prevInteractionsInPeriod = period.prevLikes + period.prevComments + period.prevSaves;
  const engDelta = formatDelta(interactionsInPeriod, prevInteractionsInPeriod, `in ${days}d`);

  const mixRows = [
    { key: "Likes", value: totals.likes, color: "var(--brand)" },
    { key: "Comments", value: totals.comments, color: "#38bdf8" },
    { key: "Saves", value: totals.saves, color: "#fbbf24" },
    { key: "Shares", value: totals.shares, color: "#4ade80" },
  ];

  return (
    <div className="mx-auto max-w-[1220px] space-y-5 px-4 py-6 sm:px-6" data-studio-page>
      <header className="anim-fade-up flex flex-col gap-4 border-b border-divider pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3.5 min-w-0">
          <Avatar name={profile.displayName} url={profile.avatarUrl} size={46} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-[22px] font-bold leading-7 tracking-tight text-text sm:text-[24px]">
                Creator Studio
              </h1>
              {profile.verified && <VerifiedIcon className="h-4 w-4 shrink-0" />}
            </div>
            <p className="truncate text-[13px] text-text-2">
              @{profile.username} · {totals.publishedClips.toLocaleString("en-US")} published clip{totals.publishedClips === 1 ? "" : "s"} · Last {days} days
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="Timeframe" className="inline-flex rounded-full border border-divider bg-surface p-0.5">
            {RANGES.map((n) => (
              <Link
                key={n}
                href={`/studio?days=${n}`}
                prefetch={false}
                aria-current={days === n ? "page" : undefined}
                className={`juicy-btn rounded-full px-3 py-1.5 text-[12px] font-medium tabular-nums ${
                  days === n ? "bg-[var(--brand)] text-white" : "text-text-2 hover:text-text"
                }`}
              >
                {n}d
              </Link>
            ))}
          </nav>

          {videos.length > 0 && (
            <button type="button" onClick={exportCsv} className="btn-ghost btn-sm juicy-btn whitespace-nowrap">
              Download CSV
            </button>
          )}
          <Link href={`/@${profile.username}`} className="btn-ghost btn-sm juicy-btn whitespace-nowrap">
            <UserIcon className="h-3.5 w-3.5" />
            Profile
          </Link>
          <Link href="/upload" className="btn-primary btn-sm juicy-btn whitespace-nowrap">
            <UploadIcon className="h-3.5 w-3.5" />
            Upload clip
          </Link>
        </div>
      </header>

      <section aria-label="Key creator metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile
          label="Total views"
          value={totals.views.toLocaleString("en-US")}
          subtext={`${period.views.toLocaleString("en-US")} views in last ${days} days`}
          deltaText={viewsDelta.text}
          deltaTone={viewsDelta.tone}
          delay={20}
        />
        <KpiTile
          label="Engagement rate"
          value={formatPercent(totals.engagementRate)}
          subtext={`${totals.interactions.toLocaleString("en-US")} total interactions`}
          deltaText={engDelta.text}
          deltaTone={engDelta.tone}
          delay={50}
        />
        <KpiTile
          label="Followers"
          value={profile.followerCount.toLocaleString("en-US")}
          subtext={`Following ${profile.followingCount.toLocaleString("en-US")} accounts`}
          deltaText={followsDelta.text}
          deltaTone={followsDelta.tone}
          delay={80}
        />
        <KpiTile
          label="Avg views per clip"
          value={totals.avgViewsPerClip.toLocaleString("en-US")}
          subtext={
            totals.privateClips > 0 || totals.processingClips > 0
              ? `${totals.publishedClips} ready · ${totals.privateClips} private${totals.processingClips > 0 ? ` · ${totals.processingClips} processing` : ""}`
              : `${totals.publishedClips} published clip${totals.publishedClips === 1 ? "" : "s"}`
          }
          delay={110}
        />
      </section>

      {videos.length === 0 ? (
        <section className="card anim-fade-up px-6 py-14 text-center" data-studio-empty>
          <ChartIcon className="mx-auto h-11 w-11 text-text-3" />
          <h2 className="mt-3 text-[18px] font-semibold text-text">No clip analytics yet</h2>
          <p className="mx-auto mt-1.5 max-w-[440px] text-[14px] text-text-2">
            Upload your first short clip to track daily views, engagement rate, follower growth, hashtag reach, and per-video trends here.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link href="/upload" className="btn-primary juicy-btn">
              <UploadIcon className="h-4 w-4" />
              Upload first clip
            </Link>
            <Link href={`/@${profile.username}`} className="btn-ghost juicy-btn">
              View profile
            </Link>
          </div>
        </section>
      ) : (
        <>
          <section className="grid gap-4 lg:grid-cols-2">
            <ViewsTrendChart days={daily} totalViews={period.views} />
            <EngagementActivityChart days={daily} />
          </section>

          <section className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-8">
              {selectedVideo && (
                <ClipSpotlight
                  key={selectedVideo.id}
                  video={selectedVideo}
                  mediaBase={mediaBase}
                  channelAvgViews={totals.avgViewsPerClip}
                  channelAvgEng={totals.engagementRate}
                  days={days}
                />
              )}
            </div>

            <div className="space-y-4 lg:col-span-4">
              <section className="card anim-fade-up p-4 sm:p-5" style={{ animationDelay: "220ms" }} data-studio-mix>
                <h2 className="text-[15px] font-semibold text-text">Interaction mix</h2>
                <p className="text-[12px] tabular-nums text-text-2">
                  {totals.interactions.toLocaleString("en-US")} total likes, comments, saves, and shares
                </p>

                <div className="mt-4 space-y-3">
                  {mixRows.map((row) => {
                    const share = totals.interactions > 0 ? (row.value / totals.interactions) * 100 : 0;
                    return (
                      <div key={row.key}>
                        <div className="flex items-baseline justify-between text-[13px]">
                          <span className="font-medium text-text">{row.key}</span>
                          <span className="tabular-nums text-text-2">
                            {row.value.toLocaleString("en-US")} ({share.toFixed(1)}%)
                          </span>
                        </div>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-hover">
                          <div
                            className="h-full rounded-full transition-all duration-500 ease-out"
                            style={{ width: `${Math.max(row.value > 0 ? 3 : 0, share)}%`, backgroundColor: row.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="card anim-fade-up p-4 sm:p-5" style={{ animationDelay: "250ms" }} data-studio-hashtags>
                <h2 className="text-[15px] font-semibold text-text">Top hashtags</h2>
                <p className="text-[12px] text-text-2">Ranked by cumulative views across your clips</p>

                {hashtags.length === 0 ? (
                  <p className="mt-4 text-[13px] text-text-3">Add #hashtags to your clip captions to compare topic performance.</p>
                ) : (
                  <ul className="mt-3 divide-y divide-divider">
                    {hashtags.slice(0, 6).map((h) => (
                      <li key={h.tag} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                        <div className="min-w-0">
                          <Link href={`/tag/${encodeURIComponent(h.tag)}`} className="font-semibold text-link hover:underline">
                            #{h.tag}
                          </Link>
                          <p className="text-[11px] tabular-nums text-text-3">
                            {h.videos} clip{h.videos === 1 ? "" : "s"} · {formatPercent(h.engagementRate)} eng.
                          </p>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="font-semibold text-text">{compactCount(h.views)} views</p>
                          <p className="text-[11px] text-text-3">{compactCount(h.likes)} likes</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </section>

          <section className="card anim-fade-up overflow-hidden" style={{ animationDelay: "280ms" }} data-studio-table>
            <div className="flex flex-col gap-3 border-b border-divider p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <div>
                <h2 className="text-[15px] font-semibold text-text">All clips ({filteredVideos.length})</h2>
                <p className="text-[12px] text-text-2">Click any row to load its daily breakdown in Clip deep dive.</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex h-9 items-center gap-2 rounded-full border border-divider bg-[var(--input-bg)] px-3 focus-within:border-[var(--focus)]">
                  <SearchIcon className="h-3.5 w-3.5 text-text-3" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter caption or #tag"
                    aria-label="Filter clips"
                    className="w-40 bg-transparent text-[13px] text-text placeholder:text-text-3 focus:outline-none sm:w-48"
                  />
                </label>

                <div className="inline-flex rounded-full border border-divider p-0.5" role="group" aria-label="Filter visibility">
                  {(
                    [
                      ["all", "All"],
                      ["public", "Public"],
                      ["private", "Private"],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setVisibility(key)}
                      aria-pressed={visibility === key}
                      className={`juicy-btn rounded-full px-3 py-1 text-[12px] font-medium ${
                        visibility === key ? "bg-hover text-text" : "text-text-3 hover:text-text"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredVideos.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-[14px] font-medium text-text">No matching clips</p>
                <p className="mt-1 text-[13px] text-text-2">Try clearing your search filter.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-[13px]">
                  <thead className="border-b border-divider text-[12px] text-text-3">
                    <tr>
                      <th className="py-2.5 pl-5 pr-3 font-medium">Clip</th>
                      {(
                        [
                          ["viewCount", "Views"],
                          ["periodViews", `${days}d views`],
                          ["likeCount", "Likes"],
                          ["commentCount", "Comments"],
                          ["saveCount", "Saves"],
                          ["shareCount", "Shares"],
                          ["engagementRate", "Eng. rate"],
                          ["publishedAt", "Published"],
                        ] as [SortKey, string][]
                      ).map(([key, label]) => (
                        <th key={key} className="px-3 py-2.5 text-right font-medium">
                          <button
                            type="button"
                            onClick={() => handleSort(key)}
                            className={`inline-flex items-center gap-1 hover:text-text ${sortBy === key ? "text-text font-semibold" : ""}`}
                          >
                            <span>{label}</span>
                            {sortBy === key && <span aria-hidden>{sortDesc ? "↓" : "↑"}</span>}
                          </button>
                        </th>
                      ))}
                      <th className="py-2.5 pl-3 pr-5 text-right font-medium">Open</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-divider tabular-nums">
                    {filteredVideos.map((v) => {
                      const active = selectedVideo?.id === v.id;
                      return (
                        <tr
                          key={v.id}
                          onClick={() => setSelectedId(v.id)}
                          className={`cursor-pointer transition-colors ${active ? "bg-hover" : "hover:bg-hover/60"}`}
                          data-studio-video-row={v.id}
                        >
                          <td className="py-2.5 pl-5 pr-3">
                            <div className="flex max-w-[290px] items-center gap-2.5">
                              <span className={`h-2 w-2 shrink-0 rounded-full ${active ? "bg-[var(--brand)]" : "bg-transparent"}`} aria-hidden />
                              <div className="min-w-0">
                                <p className="truncate font-medium text-text">{v.caption || "Untitled clip"}</p>
                                <p className="truncate text-[11px] text-text-3">
                                  {v.visibility === "private" ? "Private" : "Public"} · {v.status}
                                  {v.durationS !== null ? ` · ${clipLength(v.durationS)}` : ""}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-text">{v.viewCount.toLocaleString("en-US")}</td>
                          <td className="px-3 py-2.5 text-right text-text-2">{v.periodViews.toLocaleString("en-US")}</td>
                          <td className="px-3 py-2.5 text-right text-text-2">{v.likeCount.toLocaleString("en-US")}</td>
                          <td className="px-3 py-2.5 text-right text-text-2">{v.commentCount.toLocaleString("en-US")}</td>
                          <td className="px-3 py-2.5 text-right text-text-2">{v.saveCount.toLocaleString("en-US")}</td>
                          <td className="px-3 py-2.5 text-right text-text-2">{v.shareCount.toLocaleString("en-US")}</td>
                          <td className="px-3 py-2.5 text-right font-medium text-text">{formatPercent(v.engagementRate)}</td>
                          <td className="px-3 py-2.5 text-right text-text-3">{formatDateShort(v.publishedAt ?? v.createdAt)}</td>
                          <td className="py-2.5 pl-3 pr-5 text-right">
                            <Link
                              href={`/v/${v.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-[12px] font-medium text-link hover:underline"
                            >
                              Watch
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
