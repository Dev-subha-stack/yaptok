import {
  bigint,
  boolean,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  uid: text("uid").notNull().unique(),
  email: text("email").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const featureFlags = pgTable("feature_flags", {
  key: text("key").primaryKey(),
  label: text("label").notNull().default(""),
  description: text("description").notNull().default(""),
  mode: text("mode").notNull().default("everyone"),
  users: text("users").array().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
});

export const admins = pgTable("admins", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  note: text("note").notNull().default(""),
  addedAt: timestamp("added_at", { withTimezone: true }).defaultNow().notNull(),
});

export const adminLog = pgTable("admin_log", {
  id: serial("id").primaryKey(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  targetType: text("target_type").notNull().default(""),
  targetId: text("target_id").notNull().default(""),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const siteSettings = pgTable("site_settings", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  description: text("description").notNull().default(""),
  kind: text("kind").notNull(),
  value: jsonb("value").notNull(),
  options: jsonb("options").$type<string[]>().notNull().default([]),
  minValue: integer("min_value"),
  maxValue: integer("max_value"),
  sort: integer("sort").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
});

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    username: text("username").notNull().unique(),
    displayName: text("display_name").notNull().default(""),
    avatarUrl: text("avatar_url"),
    bio: text("bio").notNull().default(""),
    birthdate: date("birthdate"),
    onboarded: boolean("onboarded").notNull().default(false),
    verified: boolean("verified").notNull().default(false),
    invited: boolean("invited").notNull().default(false),
    followerCount: integer("follower_count").notNull().default(0),
    followingCount: integer("following_count").notNull().default(0),
    videoCount: integer("video_count").notNull().default(0),
    likeCount: integer("like_count").notNull().default(0),
    bannedAt: timestamp("banned_at", { withTimezone: true }),
    bannedReason: text("banned_reason"),
    bannedBy: uuid("banned_by").references(() => users.id, { onDelete: "set null" }),
    chatTheme: jsonb("chat_theme").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("profiles_discover_idx").on(t.bannedAt, t.onboarded, t.followerCount, t.videoCount)],
);

export const videos = pgTable(
  "videos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    caption: text("caption").notNull().default(""),
    hashtags: text("hashtags").array().notNull().default([]),
    visibility: text("visibility").notNull().default("public"),
    status: text("status").notNull().default("uploading"),
    sourceKey: text("source_key"),
    sourceBytes: bigint("source_bytes", { mode: "number" }),
    sourceMime: text("source_mime"),
    coverAt: doublePrecision("cover_at"),
    durationS: doublePrecision("duration_s"),
    width: integer("width"),
    height: integer("height"),
    thumbnailUrl: text("thumbnail_url"),
    hlsKey: text("hls_key"),
    renditions: jsonb("renditions"),
    previewSpriteKey: text("preview_sprite_key"),
    error: text("error"),
    likeCount: integer("like_count").notNull().default(0),
    commentCount: integer("comment_count").notNull().default(0),
    viewCount: bigint("view_count", { mode: "number" }).notNull().default(0),
    shareCount: integer("share_count").notNull().default(0),
    saveCount: integer("save_count").notNull().default(0),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: uuid("removed_by").references(() => users.id, { onDelete: "set null" }),
    removedReason: text("removed_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("videos_feed_idx").on(t.visibility, t.status, t.removedAt, t.publishedAt, t.id),
    index("videos_owner_created_idx").on(t.ownerId, t.createdAt),
    index("videos_owner_public_idx").on(t.ownerId, t.visibility, t.status, t.removedAt, t.createdAt),
    index("videos_discover_idx").on(t.visibility, t.status, t.removedAt, t.viewCount, t.publishedAt),
  ],
);

export const encodeJobs = pgTable("encode_jobs", {
  videoId: uuid("video_id")
    .primaryKey()
    .references(() => videos.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("queued"),
  progress: integer("progress").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const likes = pgTable(
  "likes",
  {
    videoId: uuid("video_id")
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.videoId, t.userId] }),
    index("likes_user_created_idx").on(t.userId, t.createdAt),
    index("likes_video_created_idx").on(t.videoId, t.createdAt),
  ],
);

export const saves = pgTable(
  "saves",
  {
    videoId: uuid("video_id")
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.videoId, t.userId] }),
    index("saves_user_created_idx").on(t.userId, t.createdAt),
    index("saves_video_created_idx").on(t.videoId, t.createdAt),
  ],
);

export const follows = pgTable(
  "follows",
  {
    followerId: uuid("follower_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    followeeId: uuid("followee_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.followerId, t.followeeId] }),
    index("follows_followee_created_idx").on(t.followeeId, t.createdAt),
    index("follows_follower_created_idx").on(t.followerId, t.createdAt),
  ],
);

export const comments = pgTable(
  "comments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    videoId: uuid("video_id")
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    body: text("body").notNull(),
    gifUrl: text("gif_url"),
    likeCount: integer("like_count").notNull().default(0),
    replyCount: integer("reply_count").notNull().default(0),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("comments_video_parent_idx").on(t.videoId, t.parentId, t.removedAt, t.createdAt),
    index("comments_parent_created_idx").on(t.parentId, t.removedAt, t.createdAt),
  ],
);

export const commentLikes = pgTable(
  "comment_likes",
  {
    commentId: uuid("comment_id")
      .notNull()
      .references(() => comments.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.commentId, t.userId] })],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    targetType: text("target_type").notNull(),
    videoId: uuid("video_id")
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    note: text("note").notNull().default(""),
    status: text("status").notNull().default("open"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("reports_status_created_idx").on(t.status, t.createdAt)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    videoId: uuid("video_id").references(() => videos.id, { onDelete: "cascade" }),
    commentId: uuid("comment_id").references(() => comments.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
    index("notifications_user_unread_idx").on(t.userId, t.readAt),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: serial("id").primaryKey(),
    senderId: uuid("sender_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    receiverId: uuid("receiver_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    body: text("body").notNull().default(""),
    gifUrl: text("gif_url"),
    videoId: uuid("video_id").references(() => videos.id, { onDelete: "set null" }),
    hadVideo: boolean("had_video").notNull().default(false),
    replyToId: integer("reply_to_id"),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("messages_receiver_unread_idx").on(t.receiverId, t.readAt, t.deletedAt),
    index("messages_sender_receiver_idx").on(t.senderId, t.receiverId, t.createdAt, t.id),
    index("messages_receiver_sender_idx").on(t.receiverId, t.senderId, t.createdAt, t.id),
  ],
);

export const messageReactions = pgTable(
  "message_reactions",
  {
    messageId: integer("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    emoji: text("emoji").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] })],
);

export const dmThemes = pgTable(
  "dm_themes",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    partnerId: uuid("partner_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    theme: jsonb("theme").$type<Record<string, unknown>>().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.partnerId] })],
);

export const mediaObjects = pgTable("media_objects", {
  key: text("key").primaryKey(),
  mime: text("mime").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const mediaChunks = pgTable(
  "media_chunks",
  {
    key: text("key")
      .notNull()
      .references(() => mediaObjects.key, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    byteStart: bigint("byte_start", { mode: "number" }).notNull(),
    byteEnd: bigint("byte_end", { mode: "number" }).notNull(),
    data: bytea("data").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.key, t.chunkIndex] }),
    index("media_chunks_key_range_idx").on(t.key, t.byteStart, t.byteEnd),
  ],
);

export const mediaUploadParts = pgTable(
  "media_upload_parts",
  {
    uploadId: uuid("upload_id").notNull(),
    partNumber: integer("part_number").notNull(),
    chunkIndex: integer("chunk_index").notNull(),
    etag: text("etag").notNull(),
    data: bytea("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.uploadId, t.partNumber, t.chunkIndex] })],
);

export const customEmojis = pgTable(
  "custom_emojis",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    creatorId: uuid("creator_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "cascade" }),
    shortcode: text("shortcode").notNull().unique(),
    imageUrl: text("image_url").notNull(),
    mime: text("mime").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("custom_emojis_creator_idx").on(t.creatorId, t.createdAt)],
);

export const videoViews = pgTable(
  "video_views",
  {
    videoId: uuid("video_id")
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.videoId, t.day] })],
);

export const videoViewLog = pgTable(
  "video_view_log",
  {
    videoId: uuid("video_id")
      .notNull()
      .references(() => videos.id, { onDelete: "cascade" }),
    viewer: text("viewer").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.videoId, t.viewer] })],
);

export const usersRelations = relations(users, ({ one }) => ({
  profile: one(profiles, { fields: [users.id], references: [profiles.id] }),
}));

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  user: one(users, { fields: [profiles.id], references: [users.id] }),
  videos: many(videos),
}));

export const videosRelations = relations(videos, ({ one }) => ({
  owner: one(profiles, { fields: [videos.ownerId], references: [profiles.id] }),
}));
