import { proxyUploadPart } from "@/lib/upload/handlers";
import { uploadContext } from "@/lib/upload/context";

/**
 * Handles both direct presigned-style PUT requests (used by the built-in server
 * storage fallback) and POST CORS-fallback requests for R2 multipart uploads.
 */
async function handlePart(request: Request) {
  const url = new URL(request.url);
  const videoId = request.headers.get("x-upload-video-id") ?? url.searchParams.get("videoId") ?? "";
  const uploadId = request.headers.get("x-upload-upload-id") ?? url.searchParams.get("uploadId") ?? "";
  const partNumber = Number(request.headers.get("x-upload-part-number") ?? url.searchParams.get("partNumber") ?? "0");
  const buffer = await request.arrayBuffer();
  const result = await proxyUploadPart({ videoId, uploadId, partNumber }, new Uint8Array(buffer), await uploadContext(request));
  const etag = typeof result.body.etag === "string" ? result.body.etag : null;
  return Response.json(result.body, {
    status: result.status,
    headers: {
      "Cache-Control": "no-store",
      ...(etag ? { ETag: etag } : {}),
    },
  });
}

export async function PUT(request: Request) {
  return handlePart(request);
}

export async function POST(request: Request) {
  return handlePart(request);
}
