import { NextRequest, NextResponse } from "next/server";
import { safeNext } from "@/lib/accounts/redirect";
import { flagOn } from "@/lib/flags";
import { isHttpsRequest } from "@/app/api/auth/session/route";
import { createYapinAuthRequest, YAPIN_TX_COOKIE } from "@/src/lib/yapin-oauth.ts";

export async function GET(request: NextRequest) {
  if (!(await flagOn("accounts", null))) {
    return NextResponse.json({ error: "Accounts are disabled right now." }, { status: 403 });
  }

  const next = safeNext(request.nextUrl.searchParams.get("next"));
  const originHint = request.nextUrl.searchParams.get("origin");
  const authReq = createYapinAuthRequest({ originHint, next, request });
  const https = isHttpsRequest(request);

  const res = NextResponse.json(
    { url: authReq.url, redirectUri: authReq.redirectUri },
    { headers: { "Cache-Control": "no-store" } },
  );
  res.cookies.set(YAPIN_TX_COOKIE, authReq.cookieToken, {
    httpOnly: true,
    path: "/",
    maxAge: 60 * 10,
    sameSite: https ? "none" : "lax",
    secure: https,
    ...(https ? { partitioned: true } : {}),
  });
  return res;
}
