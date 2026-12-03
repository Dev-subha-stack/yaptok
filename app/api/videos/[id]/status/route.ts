import { videoStatus } from "@/lib/processing/handler";
import { statusContext } from "@/lib/processing/server";

// Where a clip is on its way to ready, for the upload page to poll. Owner only, never cached. See videoStatus in lib/processing/handler.ts.
export async function GET(request: Request, ctx: RouteContext<"/api/videos/[id]/status">) {
  const { id } = await ctx.params;
  const result = await videoStatus(id, await statusContext(request));
  return Response.json(result.body, { status: result.status, headers: { "Cache-Control": "no-store" } });
}
