import { flagOn } from "@/lib/flags";
import { createMediaStorage } from "@/lib/media/r2";
import { serveDbMediaFile } from "@/lib/storage/db-media";
import { readR2Config } from "@/lib/upload/env";
import { createR2Client } from "@/lib/upload/r2";
import { queryVideoDownloadInfo } from "@/src/db/queries.ts";
import { getAuthFromRequest } from "@/src/lib/auth-server.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, ctx: RouteContext<"/api/videos/[id]/download">) {
  const { id } = await ctx.params;
  if (!(await flagOn("feed"))) {
    return Response.json({ error: "feed_off" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (!UUID_RE.test(id)) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const user = await getAuthFromRequest(request);
  const info = await queryVideoDownloadInfo(user?.id ?? null, id.toLowerCase()).catch(() => null);
  if (!info || !info.key) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const ext = info.key.split(".").pop()?.toLowerCase() ?? "mp4";
  if (ext === "m3u8") {
    return Response.json({ error: "download_unavailable" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const safeUser = info.username.replace(/[^a-zA-Z0-9_-]/g, "") || "creator";
  const filename = `yaptok-${safeUser}-${info.id.slice(0, 8)}.${ext}`;

  const r2 = readR2Config();
  if (r2) {
    const storage = createMediaStorage(createR2Client(r2), r2.bucket);
    const url = await storage.presign(info.key, 300, filename);
    return new Response(null, {
      status: 302,
      headers: {
        Location: url,
        "Cache-Control": info.isOwner ? "private, no-store" : "private, max-age=120",
      },
    });
  }

  return serveDbMediaFile(request, info.key, info.isOwner, filename);
}
