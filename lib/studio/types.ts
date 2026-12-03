export type StudioRangeDays = 7 | 14 | 30 | 90;

export type StudioProfileSummary = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  verified: boolean;
  followerCount: number;
  followingCount: number;
  videoCount: number;
  likeCount: number;
};

export type StudioDayMetric = {
  day: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
  follows: number;
};

export type StudioVideoMetric = {
  id: string;
  caption: string;
  hashtags: string[];
  visibility: "public" | "private";
  status: string;
  durationS: number | null;
  hlsKey: string | null;
  thumbnailUrl: string | null;
  sourceBytes: number | null;
  viewCount: number;
  periodViews: number;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  saveCount: number;
  engagementRate: number;
  createdAt: string;
  publishedAt: string | null;
  dailyViews: { day: string; views: number }[];
};

export type StudioHashtagStat = {
  tag: string;
  videos: number;
  views: number;
  likes: number;
  engagementRate: number;
};

export type StudioPeriodSummary = {
  views: number;
  prevViews: number;
  likes: number;
  prevLikes: number;
  comments: number;
  prevComments: number;
  saves: number;
  prevSaves: number;
  follows: number;
  prevFollows: number;
};

export type StudioAnalytics = {
  days: StudioRangeDays;
  profile: StudioProfileSummary;
  totals: {
    views: number;
    likes: number;
    comments: number;
    shares: number;
    saves: number;
    interactions: number;
    engagementRate: number;
    avgViewsPerClip: number;
    publishedClips: number;
    privateClips: number;
    processingClips: number;
  };
  period: StudioPeriodSummary;
  daily: StudioDayMetric[];
  videos: StudioVideoMetric[];
  hashtags: StudioHashtagStat[];
};

export function clampStudioDays(raw: unknown): StudioRangeDays {
  const n = Number(raw);
  if (n === 7 || n === 14 || n === 30 || n === 90) return n;
  return 30;
}

export function studioDayLabel(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(d.getTime())
    ? day
    : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function studioNiceMax(values: number[]): number {
  const max = Math.max(0, ...values);
  if (max <= 4) return 4;
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 2, 4, 5, 10]) {
    if (m * pow >= max) return m * pow;
  }
  return 10 * pow;
}

export function formatPercent(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return "0.0%";
  const pct = ratio * 100;
  return pct >= 10 ? `${pct.toFixed(1)}%` : `${pct.toFixed(2).replace(/\.00$/, ".0")}%`;
}

export function formatDelta(current: number, previous: number, suffix: string): {
  text: string;
  tone: "up" | "down" | "flat";
} {
  const diff = current - previous;
  if (previous === 0) {
    if (current === 0) return { text: `0 ${suffix}`, tone: "flat" };
    return { text: `+${current.toLocaleString("en-US")} ${suffix}`, tone: "up" };
  }
  const pct = Math.round((diff / previous) * 100);
  if (pct > 0) return { text: `+${pct}% vs prior period`, tone: "up" };
  if (pct < 0) return { text: `${pct}% vs prior period`, tone: "down" };
  return { text: "0% vs prior period", tone: "flat" };
}
