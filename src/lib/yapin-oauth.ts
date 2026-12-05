import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { SyncedUser } from "@/src/db/users.ts";

export const YAPIN_AUTHORIZE_URL = "https://www.yapin.gg/oauth/authorize";
export const YAPIN_TOKEN_URL = "https://www.yapin.gg/api/oauth/token";
export const YAPIN_ME_URL = "https://www.yapin.gg/api/oauth/me";
export const YAPIN_TX_COOKIE = "yaptok_yapin_tx";
export const YAPIN_SESSION_TTL_S = 60 * 60 * 24 * 7;

const DEFAULT_YAPIN_CLIENT_ID = "4d63f353-1b57-43c8-b87d-1fa96549c051";
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

type PendingYapinTx = {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  next: string;
  origin: string;
  createdAt: number;
};

type YapinSessionPayload = {
  sub: string;
  uid: string;
  p: "yapin";
  iat: number;
  exp: number;
};

type GlobalWithOAuth = typeof globalThis & {
  __yaptokSessionSecret?: Buffer;
  __yapinOAuthPending?: Map<string, PendingYapinTx>;
};

const g = globalThis as GlobalWithOAuth;

function getSessionSecret(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (configured) {
    return createHash("sha256").update(configured).digest();
  }
  const serverFallback = [process.env.SQL_PASSWORD?.trim(), process.env.YAPIN_CLIENT_SECRET?.trim()]
    .filter(Boolean)
    .join(":");
  if (serverFallback) {
    return createHash("sha256").update(`yaptok-session-v1:${serverFallback}`).digest();
  }
  if (!g.__yaptokSessionSecret) {
    g.__yaptokSessionSecret = randomBytes(32);
  }
  return g.__yaptokSessionSecret;
}

function getPendingStore(): Map<string, PendingYapinTx> {
  if (!g.__yapinOAuthPending) {
    g.__yapinOAuthPending = new Map<string, PendingYapinTx>();
  }
  const now = Date.now();
  for (const [key, entry] of g.__yapinOAuthPending.entries()) {
    if (now - entry.createdAt > OAUTH_STATE_TTL_MS) {
      g.__yapinOAuthPending.delete(key);
    }
  }
  return g.__yapinOAuthPending;
}

export function getYapinClientId(): string {
  return process.env.YAPIN_CLIENT_ID?.trim() || DEFAULT_YAPIN_CLIENT_ID;
}

export function getYapinClientSecret(): string {
  return process.env.YAPIN_CLIENT_SECRET?.trim() || "";
}

function signPayload(prefix: string, data: object): string {
  const body = Buffer.from(JSON.stringify(data), "utf8").toString("base64url");
  const sig = createHmac("sha256", getSessionSecret()).update(`${prefix}.${body}`).digest("base64url");
  return `${prefix}.${body}.${sig}`;
}

function verifySignedPayload<T>(prefix: string, token: string): T | null {
  if (!token || !token.startsWith(`${prefix}.`)) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== prefix) return null;
  const body = parts[1];
  const sig = parts[2];
  if (!body || !sig) return null;

  const expected = createHmac("sha256", getSessionSecret()).update(`${prefix}.${body}`).digest();
  let actual: Buffer;
  try {
    actual = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function createYapinSessionToken(user: Pick<SyncedUser, "id" | "uid">): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: YapinSessionPayload = {
    sub: user.id,
    uid: user.uid,
    p: "yapin",
    iat: now,
    exp: now + YAPIN_SESSION_TTL_S,
  };
  return signPayload("yt1", payload);
}

export function verifyYapinSessionToken(token: string): YapinSessionPayload | null {
  const payload = verifySignedPayload<YapinSessionPayload>("yt1", token);
  if (!payload || payload.p !== "yapin" || typeof payload.sub !== "string" || typeof payload.uid !== "string") {
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= now) {
    return null;
  }
  return payload;
}

function isAllowedAppOrigin(candidate: string): string | null {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:") {
      const envOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : null;
      if (parsed.origin === envOrigin || parsed.hostname.endsWith(".run.app") || parsed.hostname.endsWith(".ai.studio")) {
        return parsed.origin;
      }
      return null;
    }
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function resolveAppOrigin(originHint?: string | null, request?: Request): string {
  const fromHint = originHint ? isAllowedAppOrigin(originHint) : null;
  if (fromHint) return fromHint;

  const headerOrigin = request?.headers.get("origin");
  const fromHeader = headerOrigin ? isAllowedAppOrigin(headerOrigin) : null;
  if (fromHeader) return fromHeader;

  const host = request?.headers.get("x-forwarded-host") ?? request?.headers.get("host");
  const proto = request?.headers.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.0.0.1") ? "http" : "https");
  if (host) {
    const fromHost = isAllowedAppOrigin(`${proto.split(",")[0].trim()}://${host.split(",")[0].trim()}`);
    if (fromHost) return fromHost;
  }

  const fromEnv = process.env.APP_URL ? isAllowedAppOrigin(process.env.APP_URL) : null;
  if (fromEnv) return fromEnv;

  return "http://localhost:3000";
}

export function createYapinAuthRequest(opts: { originHint?: string | null; next: string; request?: Request }) {
  const origin = resolveAppOrigin(opts.originHint, opts.request);
  const redirectUri = `${origin}/api/auth/yapin/callback`;
  const state = randomBytes(16).toString("hex");
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");

  const tx: PendingYapinTx = {
    state,
    codeVerifier,
    redirectUri,
    next: opts.next,
    origin,
    createdAt: Date.now(),
  };

  const store = getPendingStore();
  if (store.size > 500) {
    const oldest = store.keys().next().value;
    if (oldest) store.delete(oldest);
  }
  store.set(state, tx);

  const params = new URLSearchParams({
    client_id: getYapinClientId(),
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "identify",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  return {
    url: `${YAPIN_AUTHORIZE_URL}?${params.toString()}`,
    state,
    cookieToken: signPayload("ytx", tx),
    redirectUri,
  };
}

export function consumeYapinAuthRequest(state: string, cookieToken?: string | null): PendingYapinTx | null {
  if (!state || !/^[a-f0-9]{16,64}$/.test(state)) return null;
  const store = getPendingStore();
  const fromMemory = store.get(state);
  if (fromMemory) {
    store.delete(state);
    if (Date.now() - fromMemory.createdAt <= OAUTH_STATE_TTL_MS) {
      return fromMemory;
    }
  }
  if (cookieToken) {
    const fromCookie = verifySignedPayload<PendingYapinTx>("ytx", cookieToken);
    if (
      fromCookie &&
      fromCookie.state === state &&
      typeof fromCookie.createdAt === "number" &&
      Date.now() - fromCookie.createdAt <= OAUTH_STATE_TTL_MS
    ) {
      return fromCookie;
    }
  }
  return null;
}

export type YapinUserProfile = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

export async function exchangeYapinCode(opts: {
  code: string;
  redirectUri: string;
  codeVerifier: string;
}): Promise<{ ok: true; profile: YapinUserProfile } | { ok: false; code: string; message: string }> {
  const clientId = getYapinClientId();
  const clientSecret = getYapinClientSecret();

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: opts.code,
    redirect_uri: opts.redirectUri,
    client_id: clientId,
    code_verifier: opts.codeVerifier,
  });
  if (clientSecret) {
    body.set("client_secret", clientSecret);
  }

  type YapinTokenResponse = { access_token?: unknown; error?: unknown; error_description?: unknown };
  let tokenJson: YapinTokenResponse | null = null;
  let tokenRes: Response;
  try {
    tokenRes = await fetch(YAPIN_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
    });
    tokenJson = (await tokenRes.json().catch(() => null)) as YapinTokenResponse | null;
  } catch (err) {
    console.error("Yapin token request failed:", err);
    return { ok: false, code: "network_error", message: "Could not reach Yapin'. Try again." };
  }

  const accessToken = tokenJson && typeof tokenJson.access_token === "string" ? tokenJson.access_token : "";
  if (!tokenRes.ok || !accessToken) {
    const errCode = tokenJson && typeof tokenJson.error === "string" ? tokenJson.error : "token_error";
    const desc = tokenJson && typeof tokenJson.error_description === "string" ? tokenJson.error_description : "";
    console.error("Yapin token exchange rejected:", errCode, desc);
    if (errCode === "invalid_client" && !clientSecret) {
      return {
        ok: false,
        code: "missing_client_secret",
        message: "Yapin' sign-in needs YAPIN_CLIENT_SECRET set on the server.",
      };
    }
    return {
      ok: false,
      code: errCode,
      message: desc || "Yapin' sign-in could not verify your authorization. Try again.",
    };
  }

  try {
    const meRes = await fetch(YAPIN_ME_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const me = (await meRes.json().catch(() => null)) as {
      id?: unknown;
      username?: unknown;
      display_name?: unknown;
      avatar_url?: unknown;
    } | null;

    if (!meRes.ok || !me || (typeof me.id !== "string" && typeof me.id !== "number")) {
      return { ok: false, code: "me_error", message: "Could not read your Yapin' profile. Try again." };
    }

    const id = String(me.id);
    const username = typeof me.username === "string" && me.username.trim() ? me.username.trim() : `yapin_${id}`;
    const displayName =
      typeof me.display_name === "string" && me.display_name.trim() ? me.display_name.trim() : username;
    const avatarUrl =
      typeof me.avatar_url === "string" && /^https:\/\//.test(me.avatar_url) ? me.avatar_url : null;

    return { ok: true, profile: { id, username, displayName, avatarUrl } };
  } catch (err) {
    console.error("Yapin /me request failed:", err);
    return { ok: false, code: "me_network_error", message: "Could not load your Yapin' profile. Try again." };
  }
}
