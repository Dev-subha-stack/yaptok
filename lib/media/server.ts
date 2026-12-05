import "server-only";
import { flagOn } from "@/lib/flags";
import { readR2Config } from "@/lib/upload/env";
import { createR2Client } from "@/lib/upload/r2";
import { getMediaViewerIdFromRequest } from "@/src/lib/auth-server.ts";
import type { MediaContext } from "./media";
import { createMediaStorage } from "./r2";
import { getCachedPublicVideoMedia, queryVideoMediaAccess } from "@/src/db/queries.ts";

/** The real Cloud SQL, flag and R2 for /api/media/[video]/[...path]. */
export async function mediaContext(request?: Request): Promise<MediaContext> {
  const r2 = readR2Config();
  return {
    db: {
      async watchVideo(id) {
        try {
          const cached = getCachedPublicVideoMedia(id);
          if (cached) {
            return { status: cached.status, is_owner: false, hls_key: cached.hlsKey };
          }
          const viewerId = await getMediaViewerIdFromRequest(request);
          const row = await queryVideoMediaAccess(viewerId, id);
          if (!row?.status) return null;
          return { status: row.status, is_owner: row.is_owner === true, hls_key: row.hls_key ?? null };
        } catch (error) {
          console.error("watchVideo failed:", error);
          return null;
        }
      },
    },
    flagOn: () => flagOn("feed"),
    storage: r2 ? createMediaStorage(createR2Client(r2), r2.bucket) : null,
  };
}
