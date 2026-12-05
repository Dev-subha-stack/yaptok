import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { InboxList } from "@/components/inbox/InboxList";
import { getCurrentUser } from "@/lib/auth";
import { flagOn } from "@/lib/flags";
import { readNotices } from "@/lib/social/inbox";
import { queryDmUnread, queryInboxPage } from "@/src/db/queries.ts";

export const metadata = { title: "Inbox | YapTok" };

async function Inbox() {
  await connection();
  const user = await getCurrentUser();
  if (!(await flagOn("inbox", user?.id ?? null))) notFound();
  if (!user) redirect("/login?next=/inbox");
  const [data, messagesOn, followsOn] = await Promise.all([
    queryInboxPage(user.id).catch(() => []),
    flagOn("messages", user.id),
    flagOn("follows", user.id),
  ]);
  const unread = messagesOn ? Number(await queryDmUnread(user.id).catch(() => 0)) || 0 : null;
  return <InboxList notices={readNotices(data)} messagesUnread={unread} followsOn={followsOn} />;
}

/** The activity inbox: who liked, commented, replied or followed. */
export default function InboxPage() {
  return (
    <div className="mx-auto max-w-[560px] px-4 py-6 sm:px-6">
      <h1 className="text-[24px] font-medium leading-8 text-text">Inbox</h1>
      <Suspense fallback={<div className="mt-4 h-14 rounded-xl bg-skeleton" aria-hidden />}>
        <Inbox />
      </Suspense>
    </div>
  );
}
