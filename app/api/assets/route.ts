import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { deleteR2Asset, putR2Asset } from "@/lib/media/r2";
import {
  AVATAR_MAX_BYTES,
  EMOJI_MAX_BYTES,
  IMAGE_ASSET_TYPES,
  normalizeShortcode,
  shortcodeProblem,
} from "@/lib/rich/tokens";
import { THEME_IMAGE_MAX_BYTES } from "@/lib/social/chat-theme";
import { THEME_IMAGE_MAX_BYTES } from "@/lib/social/chat-theme";
import { deleteDbAsset, saveDbAsset } from "@/lib/storage/db-media";
import { readR2Config } from "@/lib/upload/env";
import { createR2Client } from "@/lib/upload/r2";
import { db } from "@/src/db/index.ts";
import { customEmojis, profiles } from "@/src/db/schema.ts";
import { invalidateUserCache } from "@/src/db/users.ts";
import { getAuthFromRequest } from "@/src/lib/auth-server.ts";

function assetUrlForKey(key: string): string {
  return `/api/assets/${key}`;
}

function keyFromAssetUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith("/api/assets/")) return null;
  const key = url.slice("/api/assets/".length);
  if (!key || key.includes("..") || key.includes("\0")) return null;
  return key;
}

async function storeAsset(key: string, buffer: Buffer, mime: string) {
  const r2 = readR2Config();
  if (r2) {
    await putR2Asset(createR2Client(r2), r2.bucket, key, buffer, mime);
  } else {
    await saveDbAsset(key, buffer, mime);
  }
}

async function removeStoredAsset(key: string | null) {
  if (!key) return;
  const r2 = readR2Config();
  if (r2) {
    await deleteR2Asset(createR2Client(r2), r2.bucket, key);
  } else {
    await deleteDbAsset(key);
  }
}

export async function POST(request: Request) {
  const user = await getAuthFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
  }
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, user.id)).limit(1);
  if (!profile) {
    return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
  }
  if (profile.bannedAt) {
    return NextResponse.json({ error: "banned" }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const kind = String(form.get("kind") ?? "");
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "missing_file" }, { status: 400 });
  }

  const mime = file.type.toLowerCase();
  const ext = IMAGE_ASSET_TYPES[mime];
  if (!ext) {
    return NextResponse.json({ error: "bad_image_type" }, { status: 400 });
  }

  if (kind === "avatar") {
    if (file.size <= 0 || file.size > AVATAR_MAX_BYTES) {
      return NextResponse.json({ error: "avatar_too_large" }, { status: 400 });
    }
    const key = `avatars/${user.id}/${randomUUID()}.${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    await storeAsset(key, bytes, mime);
    const avatarUrl = assetUrlForKey(key);
    const oldKey = keyFromAssetUrl(profile.avatarUrl);
    await db.update(profiles).set({ avatarUrl }).where(eq(profiles.id, user.id));
    invalidateUserCache(user.id);
    if (oldKey && oldKey !== key) void removeStoredAsset(oldKey);
    return NextResponse.json({ ok: true, avatarUrl });
  }

  if (kind === "emoji") {
    if (file.size <= 0 || file.size > EMOJI_MAX_BYTES) {
      return NextResponse.json({ error: "emoji_too_large" }, { status: 400 });
    }
    const rawShortcode = String(form.get("shortcode") ?? "");
    const clean = normalizeShortcode(rawShortcode);
    const problem = shortcodeProblem(clean);
    if (problem) {
      return NextResponse.json({ error: "bad_shortcode", message: problem }, { status: 400 });
    }

    const [taken] = await db
      .select({ id: customEmojis.id })
      .from(customEmojis)
      .where(eq(customEmojis.shortcode, clean))
      .limit(1);
    if (taken) {
      return NextResponse.json({ error: "shortcode_taken", message: `:${clean}: is already taken.` }, { status: 409 });
    }

    const key = `emojis/${user.id}/${clean}-${randomUUID().slice(0, 8)}.${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    await storeAsset(key, bytes, mime);
    const imageUrl = assetUrlForKey(key);

    try {
      const [inserted] = await db
        .insert(customEmojis)
        .values({
          creatorId: user.id,
          shortcode: clean,
          imageUrl,
          mime,
        })
        .returning();

      return NextResponse.json({
        ok: true,
        emoji: {
          id: inserted.id,
          shortcode: inserted.shortcode,
          imageUrl: inserted.imageUrl,
          creatorId: profile.id,
          creatorUsername: profile.username,
          creatorDisplayName: profile.displayName || profile.username,
          mine: true,
        },
      });
    } catch {
      void removeStoredAsset(key);
      return NextResponse.json({ error: "shortcode_taken", message: `:${clean}: is already taken.` }, { status: 409 });
    }
  }

  if (kind === "poster") {
    if (mime === "image/gif" || file.size <= 0 || file.size > 1024 * 1024) {
      return NextResponse.json({ error: "poster_invalid" }, { status: 400 });
    }
    const key = `posters/${user.id}/${randomUUID()}.${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    await storeAsset(key, bytes, mime);
    return NextResponse.json({ ok: true, posterUrl: assetUrlForKey(key) });
  }

  if (kind === "chat_theme") {
    if (file.size <= 0 || file.size > THEME_IMAGE_MAX_BYTES) {
      return NextResponse.json({ error: "theme_image_too_large" }, { status: 400 });
    }
    const key = `themes/${user.id}/${randomUUID()}.${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    await storeAsset(key, bytes, mime);
    return NextResponse.json({ ok: true, imageUrl: assetUrlForKey(key) });
  }

  return NextResponse.json({ error: "bad_kind" }, { status: 400 });
}

export async function DELETE(request: Request) {
  const user = await getAuthFromRequest(request);
  if (!user) {
    return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
  }
  const [profile] = await db.select().from(profiles).where(eq(profiles.id, user.id)).limit(1);
  if (!profile) {
    return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { kind?: string; id?: string } | null;
  if (body?.kind === "avatar") {
    const oldKey = keyFromAssetUrl(profile.avatarUrl);
    await db.update(profiles).set({ avatarUrl: null }).where(eq(profiles.id, user.id));
    invalidateUserCache(user.id);
    void removeStoredAsset(oldKey);
    return NextResponse.json({ ok: true });
  }

  if (body?.kind === "emoji" && typeof body.id === "string") {
    const [deleted] = await db
      .delete(customEmojis)
      .where(and(eq(customEmojis.id, body.id), eq(customEmojis.creatorId, user.id)))
      .returning();
    if (!deleted) {
      return NextResponse.json({ error: "not_found" }, { status: 404 });
    }
    void removeStoredAsset(keyFromAssetUrl(deleted.imageUrl));
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "bad_request" }, { status: 400 });
}
