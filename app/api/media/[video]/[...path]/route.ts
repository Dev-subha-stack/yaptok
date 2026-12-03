import { flagOn } from "@/lib/flags";
import { cleanMediaPath, folderOf, serveMedia } from "@/lib/media/media";
import { mediaContext } from "@/lib/media/server";
import { serveLocalMediaFile } from "@/lib/storage/local";
import { readR2Config } from "@/lib/upload/env";
import { queryVideoById } from "@/src/db/queries.ts";
import { getAuthFromRequest } from "@/src/lib/auth-server.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The player's files for one clip, from R2 when configured or from built-in
// server storage otherwise.
export async function GET(request: Request, ctx: RouteContext<"/api/media/[video]/[...path]">) {
  const { video, path } = await ctx.params;
  if (readR2Config()) {
    const result = await serveMedia(video, path, await mediaContext(request));
    return new Response(result.body, { status: result.status, headers: result.headers });
  }

  if (!(await flagOn("feed"))) {
    return Response.json({ error: "feed_off" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (!UUID_RE.test(video)) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const file = cleanMediaPath(path);
  if (!file) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const user = await getAuthFromRequest(request);
  const row = await queryVideoById(user?.id ?? null, video.toLowerCase()).catch(() => null);
  const folder = row?.hls_key ? folderOf(String(row.hls_key)) : null;
  if (!row || !folder) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  return serveLocalMediaFile(request, `${folder}/${file.path}`, row.mine === true);
}
