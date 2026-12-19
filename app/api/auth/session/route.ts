import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  getAuthFromRequest,
  SESSION_COOKIE_NAME,
  verifyFirebaseToken,
} from "@/src/lib/auth-server.ts";
import { YAPIN_SESSION_TTL_S } from "@/src/lib/yapin-oauth.ts";
import type { SyncedUser } from "@/src/db/users.ts";

export function isHttpsRequest(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto") ?? "";
  const forwarded = request.headers.get("forwarded") ?? "";
  const origin = request.headers.get("origin") ?? "";
  const referer = request.headers.get("referer") ?? "";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  return (
    proto.includes("https") ||
    forwarded.includes("proto=https") ||
    origin.startsWith("https://") ||
    referer.startsWith("https://") ||
    request.url.startsWith("https://") ||
    host.endsWith(".run.app") ||
    Boolean(process.env.K_SERVICE)
  );
}

/** Sets the legacy Yapin session cookie. Neon Auth sessions use their own
 * separate signed cookie and are handled by the Managed Better Auth SDK. */
export function setSessionCookie(res: NextResponse, token: string, https: boolean) {
  const maxAge = token.startsWith("yt1.") ? YAPIN_SESSION_TTL_S : 60 * 60;
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: "/",
    maxAge,
    sameSite: https ? "none" : "lax",
    secure: https,
    ...(https ? { partitioned: true } : {}),
  });
}

function serializeUser(user: SyncedUser) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    onboarded: user.onboarded,
  };
}

function setYapinSessionCookie(res: NextResponse, token: string, https: boolean) {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    path: "/",
    maxAge: YAPIN_SESSION_TTL_S,
    sameSite: https ? "none" : "lax",
    secure: https,
    ...(https ? { partitioned: true } : {}),
  });
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
  const user = await getAuthFromRequest(request);

  if (!user) {
    return NextResponse.json(
      { user: null, admin: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const res = NextResponse.json(
    { user: serializeUser(user), admin: user.admin },
    { headers: { "Cache-Control": "no-store" } },
  );
  if (bearerToken.startsWith("yt1.") && !cookieToken) {
    setYapinSessionCookie(res, bearerToken, isHttpsRequest(request));
  }
  return res;
}

/** This POST endpoint is reserved for Yapin's signed external session token. */
export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Unauthorized: Missing token" }, { status: 401 });
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token.startsWith("yt1.")) {
    return NextResponse.json({ error: "Unauthorized: Unsupported external session" }, { status: 401 });
  }

  const user = await verifyFirebaseToken(token);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized: Invalid token" }, { status: 401 });
  }

  const res = NextResponse.json({ user: serializeUser(user), admin: user.admin });
  setYapinSessionCookie(res, token, isHttpsRequest(request));
  return res;
}

export async function DELETE(request: Request) {
  const https = isHttpsRequest(request);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    path: "/",
    maxAge: 0,
    sameSite: https ? "none" : "lax",
    secure: https,
    ...(https ? { partitioned: true } : {}),
  });
  return res;
}
