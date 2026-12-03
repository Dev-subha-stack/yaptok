import "server-only";
import { flagOn } from "@/lib/flags";
import { getAuthFromRequest } from "@/src/lib/auth-server.ts";
import type { StatusContext, StatusVideoRow } from "./handler";
import { signedThumbnailUrl } from "./media";
import { getEncodeJobRecord, getVideoStatusRecord } from "@/src/db/queries.ts";

/** The real Cloud SQL, session and flag for /api/videos/[id]/status. */
export async function statusContext(request?: Request): Promise<StatusContext> {
  const user = await getAuthFromRequest(request);
  return {
    db: {
      async video(id) {
        try {
          const row = await getVideoStatusRecord(id);
          return (row as StatusVideoRow | null) ?? null;
        } catch (error) {
          console.error("getVideoStatusRecord failed:", error);
          return null;
        }
      },
      async job(videoId) {
        try {
          return await getEncodeJobRecord(videoId);
        } catch (error) {
          console.error("getEncodeJobRecord failed:", error);
          return null;
        }
      },
    },
    userId: async () => user?.id ?? null,
    flagOn: (userId) => flagOn("processing", userId),
    thumbnail: signedThumbnailUrl,
  };
}
