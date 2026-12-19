import { eq } from "drizzle-orm";
import { db } from "./index.ts";
import { admins, profiles, users } from "./schema.ts";
import { RESERVED_USERNAMES } from "@/lib/accounts/validation";

function buildDefaultUsername(uid: string, email: string, preferredUsername?: string | null): string {
  if (preferredUsername) {
    const cleaned = preferredUsername.trim().replace(/^@/, "").toLowerCase().replace(/[^a-z0-9_]/g, "");
    if (cleaned.length >= 3 && !RESERVED_USERNAMES.has(cleaned)) {
      return cleaned.slice(0, 24);
    }
  }
  const raw = (email.split("@")[0] || "user").toLowerCase().replace(/[^a-z0-9_]/g, "");
  const suffix = uid.replace(/[^a-z0-9]/gi, "").toLowerCase().slice(0, 6) || "member";
  const prefix = raw.slice(0, 14) || "user";
  const candidate = `${prefix}_${suffix}`.slice(0, 24);
  if (candidate.length >= 3 && !RESERVED_USERNAMES.has(candidate)) return candidate;
  return `user_${suffix}`.slice(0, 24);
}

export type SyncedUser = {
  id: string;
  uid: string;
  email: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  onboarded: boolean;
  verified: boolean;
  invited: boolean;
  banned: boolean;
  admin: boolean;
};

const USER_CACHE_TTL_MS = 180_000;
const USER_CACHE_MAX = 500;
type CachedUserEntry = { user: SyncedUser; expiresAt: number };
const userByIdCache = new Map<string, CachedUserEntry>();
const userByUidCache = new Map<string, CachedUserEntry>();

function pruneUserCache(map: Map<string, CachedUserEntry>) {
  if (map.size < USER_CACHE_MAX) return;
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) map.delete(k);
  }
  while (map.size >= USER_CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (!oldest) break;
    map.delete(oldest);
  }
}

function setUserCache(user: SyncedUser) {
  const entry: CachedUserEntry = { user, expiresAt: Date.now() + USER_CACHE_TTL_MS };
  pruneUserCache(userByIdCache);
  pruneUserCache(userByUidCache);
  userByIdCache.set(user.id, entry);
  userByUidCache.set(user.uid, entry);
}

export function invalidateUserCache(idOrUid?: string | null) {
  if (!idOrUid) {
    userByIdCache.clear();
    userByUidCache.clear();
    return;
  }
  const byId = userByIdCache.get(idOrUid);
  if (byId) {
    userByIdCache.delete(idOrUid);
    userByUidCache.delete(byId.user.uid);
  }
  const byUid = userByUidCache.get(idOrUid);
  if (byUid) {
    userByUidCache.delete(idOrUid);
    userByIdCache.delete(byUid.user.id);
  }
}

function mapJoinedUserRow(
  userRow: typeof users.$inferSelect,
  profileRow: typeof profiles.$inferSelect | null,
  adminRow: { userId: string } | null,
): SyncedUser {
  const fallbackUsername = buildDefaultUsername(userRow.uid, userRow.email);
  return {
    id: userRow.id,
    uid: userRow.uid,
    email: userRow.email,
    username: profileRow?.username ?? fallbackUsername,
    displayName: profileRow?.displayName || profileRow?.username || fallbackUsername,
    avatarUrl: profileRow?.avatarUrl ?? null,
    bio: profileRow?.bio ?? "",
    onboarded: profileRow?.onboarded ?? false,
    verified: profileRow?.verified ?? false,
    invited: profileRow?.invited ?? false,
    banned: Boolean(profileRow?.bannedAt),
    admin: Boolean(adminRow),
  };
}

/**
 * Loads an already-synced user by internal UUID in one single JOIN.
 */
export async function getUserById(userId: string): Promise<SyncedUser | null> {
  const cached = userByIdCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) return cached.user;
  try {
    const [row] = await db
      .select({ user: users, profile: profiles, adminUserId: admins.userId })
      .from(users)
      .leftJoin(profiles, eq(profiles.id, users.id))
      .leftJoin(admins, eq(admins.userId, users.id))
      .where(eq(users.id, userId))
      .limit(1);
    if (!row) return null;
    const synced = mapJoinedUserRow(row.user, row.profile, row.adminUserId ? { userId: row.adminUserId } : null);
    setUserCache(synced);
    return synced;
  } catch (error) {
    console.error("Failed to look up user in database:", error);
    return null;
  }
}

/**
 * Read-only lookup by external identity ID. Used by Yapin session resolution.
 */
export async function getUserByUid(uid: string): Promise<SyncedUser | null> {
  const cached = userByUidCache.get(uid);
  if (cached && cached.expiresAt > Date.now()) return cached.user;
  try {
    const [row] = await db
      .select({ user: users, profile: profiles, adminUserId: admins.userId })
      .from(users)
      .leftJoin(profiles, eq(profiles.id, users.id))
      .leftJoin(admins, eq(admins.userId, users.id))
      .where(eq(users.uid, uid))
      .limit(1);
    if (!row) return null;
    const synced = mapJoinedUserRow(row.user, row.profile, row.adminUserId ? { userId: row.adminUserId } : null);
    setUserCache(synced);
    return synced;
  } catch (error) {
    console.error("Failed to look up user by uid in database:", error);
    return null;
  }
}

/**
 * Upserts the external identity into the app's Postgres users table and creates
 * a default profile only when no profile exists.
 */
export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string,
  avatarUrl?: string | null,
  preferredUsername?: string | null,
): Promise<SyncedUser> {
  try {
    const safeEmail = email || `${uid}@identity.local`;
    const [userRow] = await db
      .insert(users)
      .values({ uid, email: safeEmail })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: safeEmail },
      })
      .returning();

    const defaultUsername = buildDefaultUsername(uid, safeEmail, preferredUsername);
    const cleanDisplay = (displayName ?? safeEmail.split("@")[0] ?? defaultUsername).trim().slice(0, 50);
    const cleanAvatar = avatarUrl && /^https:\/\//.test(avatarUrl) ? avatarUrl : null;

    let [profileRow] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.id, userRow.id))
      .limit(1);

    if (!profileRow) {
      const fallbackUsername = `user_${userRow.id.replace(/-/g, "").slice(0, 12)}`;
      try {
        await db
          .insert(profiles)
          .values({
            id: userRow.id,
            username: defaultUsername,
            displayName: cleanDisplay,
            avatarUrl: cleanAvatar,
            onboarded: false,
          })
          .onConflictDoNothing({ target: profiles.id });
      } catch {
        await db
          .insert(profiles)
          .values({
            id: userRow.id,
            username: fallbackUsername,
            displayName: cleanDisplay,
            avatarUrl: cleanAvatar,
            onboarded: false,
          })
          .onConflictDoNothing({ target: profiles.id });
      }

      [profileRow] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.id, userRow.id))
        .limit(1);
    }

    const [adminRow] = await db
      .select({ userId: admins.userId })
      .from(admins)
      .where(eq(admins.userId, userRow.id))
      .limit(1);

    const p = profileRow;
    const synced: SyncedUser = {
      id: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
      username: p?.username ?? defaultUsername,
      displayName: p?.displayName || p?.username || defaultUsername,
      avatarUrl: p?.avatarUrl ?? null,
      bio: p?.bio ?? "",
      onboarded: p?.onboarded ?? false,
      verified: p?.verified ?? false,
      invited: p?.invited ?? false,
      banned: Boolean(p?.bannedAt),
      admin: Boolean(adminRow),
    };
    setUserCache(synced);
    return synced;
  } catch (error) {
    console.error("Failed to sync user in database:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

/**
 * Sync a Neon Auth identity to YapTok's existing users/profiles tables.
 * When Neon has verified the email (for example, a Google OAuth account),
 * migrate the old external UID onto that row so existing profiles, videos,
 * follows, admin membership, and other foreign keys keep their UUIDs.
 */
export async function getOrCreateNeonUser(
  uid: string,
  email: string,
  displayName?: string,
  avatarUrl?: string | null,
  emailVerified = false,
): Promise<SyncedUser> {
  const normalizedEmail = email.trim().toLowerCase();

  if (emailVerified && normalizedEmail) {
    try {
      const [existing] = await db
        .select({ id: users.id, uid: users.uid })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);

      if (existing && existing.uid !== uid) {
        await db.update(users).set({ uid, email: normalizedEmail }).where(eq(users.id, existing.id));
        invalidateUserCache(existing.id);
        invalidateUserCache(existing.uid);
      }
    } catch (error) {
      console.error("Could not link verified Neon Auth identity to an existing profile:", error);
      throw error;
    }
  }

  return getOrCreateUser(uid, normalizedEmail, displayName, avatarUrl);
}
