import { NextResponse } from "next/server";
import { invalidateFlagsCache } from "@/lib/flags";
import { invalidateSettingsCache } from "@/lib/site/settings";
import { invalidateUserCache } from "@/src/db/users.ts";
import { getAuthFromRequest } from "@/src/lib/auth-server.ts";
import { RpcError } from "@/src/db/errors.ts";
import {
  addComment,
  completeSignup,
  deleteAccount,
  deleteComment,
  deleteMessage,
  deleteVideo,
  editMessage,
  markInboxRead,
  queryAvailableEmojis,
  queryCommentReplies,
  queryDmThread,
  queryDmThreads,
  queryDmUnread,
  queryFeedPage,
  queryFollowList,
  queryInboxUnread,
  queryUnreadCounts,
  queryVideoComments,
  reactMessage,
  recordShare,
  recordView,
  sendMessage,
  setChatTheme,
  submitReport,
  toggleCommentLike,
  toggleFollow,
  toggleLike,
  toggleSave,
  updateProfile,
  usernameAvailable,
} from "@/src/db/queries.ts";
import {
  adminBanUser,
  adminDismissReport,
  adminRemoveComment,
  adminRemoveVideo,
  adminRestoreVideo,
  adminSetFeatureFlag,
  adminSetMark,
  adminSetSiteSetting,
  adminUnbanUser,
} from "@/src/db/admin-queries.ts";

type Args = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { fn?: string; args?: Args } | null;
  const fn = body?.fn;
  const args: Args = body?.args && typeof body.args === "object" ? body.args : {};
  if (!fn || typeof fn !== "string") {
    return NextResponse.json({ error: { code: "bad_request", message: "bad_request" } }, { status: 400 });
  }

  try {
    const user = await getAuthFromRequest(request);
    const uid = user?.id ?? null;
    let data: unknown;

    switch (fn) {
      case "feed_page":
      case "following_page":
        data = await queryFeedPage(uid, {
          source: fn,
          limit: typeof args.p_limit === "number" ? args.p_limit : 8,
          before: typeof args.p_before === "string" ? args.p_before : null,
          beforeId: typeof args.p_before_id === "string" ? args.p_before_id : null,
        });
        break;
      case "toggle_like":
        data = await toggleLike(uid, str(args.p_video), args.p_on === true);
        break;
      case "toggle_save":
        data = await toggleSave(uid, str(args.p_video), args.p_on === true);
        break;
      case "toggle_follow":
        data = await toggleFollow(uid, str(args.p_user), args.p_on === true);
        break;
      case "video_comments":
        data = await queryVideoComments(uid, str(args.p_video), typeof args.p_limit === "number" ? args.p_limit : 50);
        break;
      case "comment_replies":
        data = await queryCommentReplies(uid, str(args.p_comment));
        break;
      case "add_comment":
        data = await addComment(
          uid,
          str(args.p_video),
          str(args.p_body),
          typeof args.p_parent === "string" ? args.p_parent : null,
          typeof args.p_gif === "string" ? args.p_gif : null,
        );
        break;
      case "delete_comment":
        data = await deleteComment(uid, str(args.p_comment));
        break;
      case "toggle_comment_like":
        data = await toggleCommentLike(uid, str(args.p_comment), args.p_on === true);
        break;
      case "record_view":
        data = await recordView(uid, str(args.p_video), typeof args.p_viewer_key === "string" ? args.p_viewer_key : null);
        break;
      case "record_share":
        data = await recordShare(uid, str(args.p_video));
        break;
      case "report_content":
        data = await submitReport(
          uid,
          args.p_type === "comment" ? "comment" : "video",
          str(args.p_id),
          str(args.p_reason),
          str(args.p_note),
        );
        break;
      case "delete_video":
        data = await deleteVideo(uid, str(args.video_id));
        break;
      case "inbox_unread":
        data = await queryInboxUnread(uid);
        break;
      case "inbox_mark_read":
        data = await markInboxRead(uid);
        break;
      case "dm_unread":
        data = await queryDmUnread(uid);
        break;
      case "unread_counts":
        data = await queryUnreadCounts(uid, {
          inbox: args.inbox !== false,
          dm: args.dm !== false,
        });
        break;
      case "dm_threads":
        data = await queryDmThreads(uid, typeof args.p_limit === "number" ? args.p_limit : 40);
        break;
      case "dm_thread":
        data = await queryDmThread(uid, str(args.p_username));
        break;
      case "send_message":
        data = await sendMessage(
          uid,
          str(args.p_to),
          str(args.p_body),
          typeof args.p_video === "string" ? args.p_video : null,
          typeof args.p_gif === "string" ? args.p_gif : null,
          typeof args.p_reply_to === "number" ? args.p_reply_to : null,
        );
        break;
      case "edit_message":
        data = await editMessage(uid, Number(args.p_id), str(args.p_body));
        break;
      case "delete_message":
        data = await deleteMessage(uid, Number(args.p_id));
        break;
      case "react_message":
        data = await reactMessage(uid, Number(args.p_id), str(args.p_emoji));
        break;
      case "set_chat_theme":
        data = await setChatTheme(
          uid,
          typeof args.p_partner === "string" ? args.p_partner : null,
          args.p_theme,
          args.p_scope === "global" ? "global" : "thread",
        );
        break;
      case "available_emojis":
        data = await queryAvailableEmojis(uid);
        break;
      case "follow_list":
        data = await queryFollowList(
          uid,
          str(args.p_username),
          args.p_kind === "following" ? "following" : args.p_kind === "friends" ? "friends" : "followers",
          typeof args.p_limit === "number" ? args.p_limit : 50,
        );
        break;
      case "username_available":
        data = await usernameAvailable(str(args.name), uid);
        break;
      case "complete_signup":
        data = await completeSignup(uid, str(args.username), str(args.birthdate));
        break;
      case "update_profile":
        data = await updateProfile(uid, {
          displayName: str(args.display_name),
          username: str(args.username),
          bio: str(args.bio),
        });
        break;
      case "delete_account":
        data = await deleteAccount(uid);
        break;
      case "set_site_setting":
        data = await adminSetSiteSetting(uid, str(args.p_key), args.p_value);
        invalidateSettingsCache();
        break;
      case "set_feature_flag":
        data = await adminSetFeatureFlag(uid, str(args.p_key), str(args.p_mode));
        invalidateFlagsCache();
        break;
      case "admin_remove_comment":
        data = await adminRemoveComment(uid, str(args.p_comment));
        break;
      case "admin_remove_video":
        data = await adminRemoveVideo(uid, str(args.p_video), str(args.p_reason));
        break;
      case "admin_restore_video":
        data = await adminRestoreVideo(uid, str(args.p_video));
        break;
      case "admin_dismiss_report":
        data = await adminDismissReport(uid, str(args.p_report));
        break;
      case "admin_set_mark":
        data = await adminSetMark(uid, str(args.p_user), args.p_mark === "invited" ? "invited" : "verified", args.p_on === true);
        invalidateUserCache(str(args.p_user));
        break;
      case "admin_ban":
        data = await adminBanUser(uid, str(args.p_user), str(args.p_reason));
        invalidateUserCache(str(args.p_user));
        break;
      case "admin_unban":
        data = await adminUnbanUser(uid, str(args.p_user));
        invalidateUserCache(str(args.p_user));
        break;
      default:
        return NextResponse.json({ error: { code: "not_found", message: "not_found" } }, { status: 404 });
    }

    return NextResponse.json({ data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RpcError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.code } },
        { status: error.code === "not_signed_in" ? 401 : error.code === "not_admin" ? 403 : 400 },
      );
    }
    console.error(`RPC ${fn} failed:`, error);
    return NextResponse.json(
      { error: { code: "error", message: "Something went wrong. Try again." } },
      { status: 500 },
    );
  }
}
