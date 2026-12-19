import type { NextRequest } from "next/server";
import { getNeonAuth } from "@/lib/auth/neon";

function handlers() {
  return getNeonAuth().handler();
}

export const GET = (request: NextRequest) => handlers().GET(request);
export const POST = (request: NextRequest) => handlers().POST(request);
export const PUT = (request: NextRequest) => handlers().PUT(request);
export const PATCH = (request: NextRequest) => handlers().PATCH(request);
export const DELETE = (request: NextRequest) => handlers().DELETE(request);
