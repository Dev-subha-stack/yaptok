import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { adminAuth } from "@/src/lib/firebase-admin.ts";
import { SESSION_COOKIE_NAME } from "@/src/lib/auth-server.ts";
import { createYapinSessionToken, verifyYapinSessionToken, YAPIN_SESSION_TTL_S } from "@/src/lib/yapin-oauth.ts";
import { getOrCreateUser, getUserById, getUserByUid, type SyncedUser } from "@/src/db/users.ts";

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

function serializeUser(user: SyncedUser) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    onboarded: user.onboarded,
  };
}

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

async function syncFromToken(token: string) {
  if (token.startsWith("yt1.")) {
    const payload = verifyYapinSessionToken(token);
    if (!payload) return { kind: "invalid-token" as const };
    try {
      const user = await getUserById(payload.sub);
      if (!user || user.uid !== payload.uid) return { kind: "invalid-token" as const };
      if (user.banned) return { kind: "banned" as const };
      return { kind: "ok" as const, user };
    } catch (error) {
      console.error("Failed to load Yapin user in database:", error);
      return { kind: "db-error" as const };
    }
  }

  let decoded;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error("Failed to verify Firebase ID token:", error);
    return { kind: "invalid-token" as const };
  }

  try {
    const existing = await getUserByUid(decoded.uid);
    const user =
      existing ??
      (await getOrCreateUser(
        decoded.uid,
        typeof decoded.email === "string" ? decoded.email : "",
        typeof decoded.name === "string" ? decoded.name : undefined,
        typeof decoded.picture === "string" ? decoded.picture : null,
      ));
    if (user.banned) return { kind: "banned" as const };
    return { kind: "ok" as const, user };
  } catch (error) {
    console.error("Failed to sync authenticated user in database:", error);
    return { kind: "db-error" as const };
  }
}

export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
  const cookieStore = await cookies();
  const cookieToken = cookieStore.get(SESSION_COOKIE_NAME)?.value ?? "";
  const token = bearerToken || cookieToken;

  if (!token) {
    return NextResponse.json({ user: null, admin: false }, { headers: { "Cache-Control": "no-store" } });
  }

  const synced = await syncFromToken(token);
  if (synced.kind === "invalid-token" || synced.kind === "banned") {
    return NextResponse.json({ user: null, admin: false }, { headers: { "Cache-Control": "no-store" } });
  }
  if (synced.kind === "db-error") {
    return NextResponse.json({ error: "Could not load your account. Try again." }, { status: 500 });
  }

  const res = NextResponse.json(
    { user: serializeUser(synced.user), admin: synced.user.admin },
    { headers: { "Cache-Control": "no-store" } },
  );
  if (bearerToken || !token.startsWith("yt1.")) {
    const sessionToken = token.startsWith("yt1.")
      ? token
      : createYapinSessionToken({ id: synced.user.id, uid: synced.user.uid });
    setSessionCookie(res, sessionToken, isHttpsRequest(request));
  }
  return res;
}

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Unauthorized: Missing token" }, { status: 401 });
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    return NextResponse.json({ error: "Unauthorized: Empty token" }, { status: 401 });
  }

  const synced = await syncFromToken(token);
  if (synced.kind === "invalid-token") {
    return NextResponse.json({ error: "Unauthorized: Invalid token" }, { status: 401 });
  }
  if (synced.kind === "banned") {
    return NextResponse.json({ error: "This account has been banned for breaking the rules." }, { status: 403 });
  }
  if (synced.kind === "db-error") {
    return NextResponse.json({ error: "Could not save your account. Please try again." }, { status: 500 });
  }

  const res = NextResponse.json({
    user: serializeUser(synced.user),
    admin: synced.user.admin,
  });
  const sessionToken = token.startsWith("yt1.")
    ? token
    : createYapinSessionToken({ id: synced.user.id, uid: synced.user.uid });
  setSessionCookie(res, sessionToken, isHttpsRequest(request));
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
