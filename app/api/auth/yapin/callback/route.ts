import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { isHttpsRequest, setSessionCookie } from "@/app/api/auth/session/route";
import { getOrCreateUser } from "@/src/db/users.ts";
import {
  consumeYapinAuthRequest,
  createYapinSessionToken,
  exchangeYapinCode,
  YAPIN_TX_COOKIE,
} from "@/src/lib/yapin-oauth.ts";

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function popupResultResponse(opts: {
  payload: Record<string, unknown>;
  fallbackUrl: string;
  targetOrigin: string;
  title: string;
  message: string;
  https: boolean;
}) {
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${opts.title}</title>
    <style>
      body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0d;color:#f5f5f7;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center}
      .card{max-width:360px;padding:24px;border-radius:16px;border:1px solid rgba(255,255,255,.12);background:#141418}
      a{color:#fc6a39;text-decoration:none;font-weight:600}
    </style>
  </head>
  <body>
    <div class="card">
      <p id="msg">${opts.message}</p>
      <p><a id="back" href="/">Continue to YapTok</a></p>
    </div>
    <script>
      (function () {
        var data = ${safeJsonForScript(opts.payload)};
        var fallback = ${safeJsonForScript(opts.fallbackUrl)};
        var targetOrigin = ${safeJsonForScript(opts.targetOrigin)};
        var back = document.getElementById("back");
        if (back) back.setAttribute("href", fallback);
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(data, targetOrigin);
            window.close();
            return;
          }
        } catch (e) {
          try {
            if (window.opener && !window.opener.closed) {
              window.opener.postMessage(data, "*");
              window.close();
              return;
            }
          } catch (_) {}
        }
        window.location.replace(fallback);
      })();
    </script>
  </body>
</html>`;

  const res = new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
  res.cookies.set(YAPIN_TX_COOKIE, "", {
    httpOnly: true,
    path: "/",
    maxAge: 0,
    sameSite: opts.https ? "none" : "lax",
    secure: opts.https,
    ...(opts.https ? { partitioned: true } : {}),
  });
  return res;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function GET(request: NextRequest) {
  const https = isHttpsRequest(request);
  const sp = request.nextUrl.searchParams;
  const code = sp.get("code") ?? "";
  const state = sp.get("state") ?? "";
  const oauthError = sp.get("error") ?? "";
  const oauthErrorDesc = sp.get("error_description") ?? "";

  const cookieStore = await cookies();
  const txCookie = cookieStore.get(YAPIN_TX_COOKIE)?.value ?? null;
  const tx = consumeYapinAuthRequest(state, txCookie);
  const targetOrigin = tx?.origin || request.nextUrl.origin;

  const fail = (message: string, fallback = "/login?error=yapin") =>
    popupResultResponse({
      payload: { type: "YAPIN_AUTH_ERROR", error: message },
      fallbackUrl: fallback,
      targetOrigin,
      title: "Yapin' sign in | YapTok",
      message: escapeHtml(message),
      https,
    });

  if (oauthError) {
    const msg = oauthError === "access_denied"
      ? "Yapin' sign-in was cancelled."
      : oauthErrorDesc || "Yapin' sign-in did not finish. Try again.";
    return fail(msg);
  }

  if (!code || !tx) {
    return fail("Yapin' sign-in expired or could not verify state. Try again.");
  }

  const exchanged = await exchangeYapinCode({
    code,
    redirectUri: tx.redirectUri,
    codeVerifier: tx.codeVerifier,
  });

  if (!exchanged.ok) {
    return fail(exchanged.message);
  }

  let syncedUser;
  try {
    syncedUser = await getOrCreateUser(
      `yapin:${exchanged.profile.id}`,
      `yapin_${exchanged.profile.id}@yapin.oauth.local`,
      exchanged.profile.displayName,
      exchanged.profile.avatarUrl,
      exchanged.profile.username,
    );
  } catch (err) {
    console.error("Failed to sync Yapin user:", err);
    return fail("Could not save your account. Please try again.");
  }

  if (syncedUser.banned) {
    return fail("This account has been banned for breaking the rules.", "/login?banned=1");
  }

  const sessionToken = createYapinSessionToken(syncedUser);
  const destination = syncedUser.onboarded ? tx.next : `/welcome?next=${encodeURIComponent(tx.next)}`;
  const serialized = {
    id: syncedUser.id,
    username: syncedUser.username,
    displayName: syncedUser.displayName,
    avatarUrl: syncedUser.avatarUrl,
    onboarded: syncedUser.onboarded,
  };

  const res = popupResultResponse({
    payload: {
      type: "YAPIN_AUTH_SUCCESS",
      token: sessionToken,
      user: serialized,
      admin: syncedUser.admin,
      next: destination,
    },
    fallbackUrl: destination,
    targetOrigin,
    title: "Signed in with Yapin' | YapTok",
    message: "Signed in with Yapin'. Returning to YapTok...",
    https,
  });

  setSessionCookie(res, sessionToken, https);
  return res;
}
