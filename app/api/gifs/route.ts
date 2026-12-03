import { NextResponse } from "next/server";
import { isAllowedGifUrl } from "@/lib/rich/tokens";

export type GifResult = {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
};

type CacheEntry = {
  at: number;
  payload: {
    gifs: GifResult[];
    page: number;
    hasNext: boolean;
    nextPage: number | null;
  };
};

const CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60_000;

function pickSafeUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return isAllowedGifUrl(trimmed) ? trimmed : null;
}

function normalizeGifItem(raw: unknown): GifResult | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const animatedPreview =
    r.animated_preview && typeof r.animated_preview === "object"
      ? (r.animated_preview as Record<string, unknown>)
      : null;

  const url = pickSafeUrl(r.url) ?? pickSafeUrl(animatedPreview?.url);
  if (!url) return null;
  const previewUrl = pickSafeUrl(animatedPreview?.url) ?? pickSafeUrl(r.preview_url) ?? url;
  const id = String(r.content_id ?? r.id ?? url);
  const title = typeof r.title === "string" && r.title.trim() ? r.title.trim() : "GIF";

  return { id, title, url, previewUrl };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") ?? "").trim().slice(0, 80);
  const page = Math.min(50, Math.max(1, Math.floor(Number(searchParams.get("page")) || 1)));
  const limit = Math.min(24, Math.max(1, Math.floor(Number(searchParams.get("limit")) || 18)));
  const cacheKey = `${q.toLowerCase()}::${page}::${limit}`;

  const cached = CACHE.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(cached.payload, { headers: { "Cache-Control": "public, max-age=60" } });
  }

  const endpoint = new URL(
    q ? "https://gifsnap.com/api/v1/gifs/search" : "https://gifsnap.com/api/v1/gifs/trending",
  );
  if (q) endpoint.searchParams.set("q", q);
  endpoint.searchParams.set("page", String(page));
  endpoint.searchParams.set("limit", String(limit));

  try {
    const upstream = await fetch(endpoint, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) {
      return NextResponse.json({ error: "gif_upstream_error", gifs: [], page, hasNext: false, nextPage: null }, { status: 502 });
    }
    const json = (await upstream.json().catch(() => null)) as {
      data?: unknown[];
      pagination?: { has_next?: boolean; next_page?: number | null };
    } | null;

    const list = Array.isArray(json?.data) ? json.data : [];
    const gifs = list.map(normalizeGifItem).filter((x): x is GifResult => x !== null);
    const hasNext = Boolean(json?.pagination?.has_next);
    const nextPage =
      typeof json?.pagination?.next_page === "number" ? json.pagination.next_page : hasNext ? page + 1 : null;

    const payload = { gifs, page, hasNext, nextPage };
    if (CACHE.size > 100) CACHE.clear();
    CACHE.set(cacheKey, { at: Date.now(), payload });

    return NextResponse.json(payload, { headers: { "Cache-Control": "public, max-age=60" } });
  } catch {
    return NextResponse.json({ error: "gif_fetch_failed", gifs: [], page, hasNext: false, nextPage: null }, { status: 502 });
  }
}
