import "server-only";
import { flagOn } from "@/lib/flags";
import { readR2Config } from "@/lib/upload/env";
import { createR2Client } from "@/lib/upload/r2";
import { getAuthFromRequest } from "@/src/lib/auth-server.ts";
import type { MediaContext } from "./media";
import { createMediaStorage } from "./r2";
import { queryVideoById } from "@/src/db/queries.ts";

/** The real Cloud SQL, flag and R2 for /api/media/[video]/[...path]. */
export async function mediaContext(request?: Request): Promise<MediaContext> {
  const user = await getAuthFromRequest(request);
  const r2 = readR2Config();
  return {
    db: {
      async watchVideo(id) {
        try {
          const row = await queryVideoById(user?.id ?? null, id);
          if (!row?.status) return null;
          return { status: row.status, is_owner: row.mine === true, hls_key: row.hls_key ?? null };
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
