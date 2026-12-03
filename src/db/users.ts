import { eq } from "drizzle-orm";
import { db } from "./index.ts";
import { admins, profiles, users } from "./schema.ts";
import { RESERVED_USERNAMES } from "@/lib/accounts/validation";

function buildDefaultUsername(uid: string, email: string): string {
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

/**
 * Upserts the Firebase user into Cloud SQL `users` and ensures a matching
 * `profiles` row exists.
 */
export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string,
  avatarUrl?: string | null,
): Promise<SyncedUser> {
  try {
    const safeEmail = email || `${uid}@firebase.local`;
    const [userRow] = await db
      .insert(users)
      .values({ uid, email: safeEmail })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: safeEmail },
      })
      .returning();

    const defaultUsername = buildDefaultUsername(uid, safeEmail);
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
        // Retry with guaranteed-unique fallback username if defaultUsername collided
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
    return {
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
  } catch (error) {
    console.error("Failed to sync user in database:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
