import "server-only";
import { flagOn } from "@/lib/flags";
import { getSettings } from "@/lib/site/settings";
import { createDbUploadStorage } from "@/lib/storage/db-media";
import { getAuthFromRequest } from "@/src/lib/auth-server.ts";
import { createUploadDb } from "./db";
import { readR2Config } from "./env";
import type { HandlerResult, UploadContext } from "./handlers";
import { createR2Client, createR2Storage } from "./r2";

/** The R2 or built-in Cloud SQL storage, Cloud SQL metadata and session for the upload routes. */
export async function uploadContext(request?: Request): Promise<UploadContext> {
  const r2 = readR2Config();
  const user = await getAuthFromRequest(request);
  return {
    storage: r2 ? createR2Storage(createR2Client(r2), r2.bucket) : createDbUploadStorage(),
    db: createUploadDb(user?.id ?? null),
    userId: async () => user?.id ?? null,
    flagOn: (userId) => flagOn("upload", userId),
    limits: async () => {
      const s = await getSettings();
      return { maxBytes: s.uploadMaxMb * 1024 * 1024, maxSeconds: s.uploadMaxSeconds };
    },
  };
}

/** Reads the JSON body, runs the handler and answers. Never cached. */
export async function runUploadRoute(
  request: Request,
  handler: (body: unknown, ctx: UploadContext) => Promise<HandlerResult>,
): Promise<Response> {
  const body = await request.json().catch(() => null);
  const result = await handler(body, await uploadContext(request));
  return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
