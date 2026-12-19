import { NextRequest } from "next/server";
import { getNeonAuth } from "@/lib/auth/neon";

type RouteContext = { params: Promise<{ path: string[] }> };

function handle(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE") {
  return (request: NextRequest, context: RouteContext) =>
    getNeonAuth().handler()[method](request, context);
}

export const GET = handle("GET");
export const POST = handle("POST");
export const PUT = handle("PUT");
export const PATCH = handle("PATCH");
export const DELETE = handle("DELETE");
