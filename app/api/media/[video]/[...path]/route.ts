import { getFlags } from "@/lib/flags";
import { evaluateFlag } from "@/lib/flags-core";
import { cleanMediaPath, folderOf, serveMedia } from "@/lib/media/media";
import { mediaContext } from "@/lib/media/server";
import { serveDbMediaFile } from "@/lib/storage/db-media";
import { readR2Config } from "@/lib/upload/env";
import { getCachedPublicVideoMedia, queryVideoMediaAccess } from "@/src/db/queries.ts";
import { getMediaViewerIdFromRequest } from "@/src/lib/auth-server.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The player's files for one clip, from R2 when configured or from built-in
// server storage otherwise.
export async function GET(request: Request, ctx: RouteContext<"/api/media/[video]/[...path]">) {
  const { video, path } = await ctx.params;
  if (readR2Config()) {
    const result = await serveMedia(video, path, await mediaContext(request));
    return new Response(result.body, { status: result.status, headers: result.headers });
  }

  const { flags } = await getFlags();
  const feedFlag = flags.find((f) => f.key === "feed");
  if (!feedFlag || feedFlag.mode === "off") {
    return Response.json({ error: "feed_off" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  if (!UUID_RE.test(video)) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const file = cleanMediaPath(path);
  if (!file) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }

  const normalizedId = video.toLowerCase();
  const cachedPublic = getCachedPublicVideoMedia(normalizedId);
  if (cachedPublic && feedFlag.mode === "everyone") {
    const folder = folderOf(cachedPublic.hlsKey);
    if (folder) {
      return serveDbMediaFile(request, `${folder}/${file.path}`, false);
    }
  }

  const viewerId = await getMediaViewerIdFromRequest(request);
  if (feedFlag.mode === "test" && !evaluateFlag(feedFlag, viewerId)) {
    return Response.json({ error: "feed_off" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  if (cachedPublic) {
    const folder = folderOf(cachedPublic.hlsKey);
    if (folder) {
      return serveDbMediaFile(request, `${folder}/${file.path}`, false);
    }
  }

  const row = await queryVideoMediaAccess(viewerId, normalizedId).catch(() => null);
  const folder = row?.hls_key ? folderOf(String(row.hls_key)) : null;
  if (!row || !folder) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const isPrivateOnly = row.is_public_ready !== true;
  return serveDbMediaFile(request, `${folder}/${file.path}`, isPrivateOnly);
}
