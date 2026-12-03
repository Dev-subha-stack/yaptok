import "server-only";
import type { UploadDb, VideoRow } from "./handlers";
import {
  abandonUploadRecord,
  createUploadRecord,
  finishUploadRecord,
  getVideoForUpload,
} from "@/src/db/queries.ts";

/** UploadDb backed by Cloud SQL Drizzle queries for the signed-in user. */
export function createUploadDb(userId: string | null): UploadDb {
  return {
    async createUpload(clip) {
      if (!userId) return { error: "not_signed_in" };
      try {
        return await createUploadRecord(userId, clip);
      } catch (error) {
        console.error("createUpload failed:", error);
        return { error: "db_error" };
      }
    },

    async getVideo(id) {
      try {
        const data = await getVideoForUpload(id);
        if (!data) return null;
        return {
          id: data.id,
          ownerId: data.ownerId,
          status: data.status,
          sourceKey: data.sourceKey,
          sourceBytes: data.sourceBytes === null ? null : Number(data.sourceBytes),
          sourceMime: data.sourceMime,
        } satisfies VideoRow;
      } catch (error) {
        console.error("getVideo failed:", error);
        return null;
      }
    },

    async finishUpload(id) {
      try {
        return await finishUploadRecord(id);
      } catch (error) {
        console.error("finishUpload failed:", error);
        return "db_error";
      }
    },

    async abandonUpload(id, reason) {
      try {
        return await abandonUploadRecord(id, reason);
      } catch (error) {
        console.error("abandonUpload failed:", error);
        return "db_error";
      }
    },
  };
}
