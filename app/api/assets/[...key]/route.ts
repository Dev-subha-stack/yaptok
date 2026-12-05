import { createMediaStorage } from "@/lib/media/r2";
import { serveDbAsset } from "@/lib/storage/db-media";
import { readR2Config } from "@/lib/upload/env";
import { createR2Client } from "@/lib/upload/r2";

const VALID_PREFIX = new Set(["avatars", "emojis", "posters", "themes"]);
const SEGMENT_RE = /^[A-Za-z0-9._-]{1,100}$/;
const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "webp", "gif"]);

export async function GET(request: Request, ctx: RouteContext<"/api/assets/[...key]">) {
  const { key: parts } = await ctx.params;
  if (!Array.isArray(parts) || parts.length !== 3) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  if (!VALID_PREFIX.has(parts[0]) || !parts.every((p) => SEGMENT_RE.test(p) && !p.includes(".."))) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const ext = parts[2].split(".").pop()?.toLowerCase() ?? "";
  if (!IMAGE_EXT.has(ext)) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const key = parts.join("/");
  const r2 = readR2Config();
  if (r2) {
    const storage = createMediaStorage(createR2Client(r2), r2.bucket);
    const url = await storage.presign(key, 3600);
    return new Response(null, {
      status: 302,
      headers: {
        Location: url,
        "Cache-Control": "public, max-age=1800",
      },
    });
  }

  return serveDbAsset(request, key);
}
