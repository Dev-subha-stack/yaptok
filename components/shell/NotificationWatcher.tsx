"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { callRpc } from "@/lib/social/client";
import { playNotificationSound, unlockNotificationAudio } from "@/lib/sound";
import { useSession } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";

const POLL_MS = 5000;

/**
 * Keeps inbox & DM unread counts fresh across the whole app and plays
 * notification sounds whenever new DMs or activity notifications arrive.
 */
export function NotificationWatcher() {
  const path = usePathname();
  const userId = useSession((s) => s.user?.id ?? null);
  const inboxOn = useSession((s) => s.flags.inbox === true);
  const messagesOn = useSession((s) => s.flags.messages === true);

  const prevUserRef = useRef<string | null>(null);
  const prevInboxRef = useRef<number | null>(null);
  const prevDmRef = useRef<number | null>(null);

  useEffect(() => {
    useUi.getState().syncNotifySounds();
    unlockNotificationAudio();
  }, []);

  useEffect(() => {
    if (prevUserRef.current !== userId) {
      prevUserRef.current = userId;
      prevInboxRef.current = null;
      prevDmRef.current = null;
      if (!userId) {
        useUi.getState().setUnread(0);
        useUi.getState().setDmUnread(0);
      }
    }
  }, [userId]);

  useEffect(() => {
    if (!userId || (!inboxOn && !messagesOn)) return;
    let cancelled = false;

    const checkCounts = async () => {
      if (cancelled || document.hidden) return;
      const [inboxRes, dmRes] = await Promise.all([
        inboxOn ? callRpc<number>("inbox_unread") : Promise.resolve(null),
        messagesOn ? callRpc<number>("dm_unread") : Promise.resolve(null),
      ]);
      if (cancelled) return;

      let playedDm = false;
      if (messagesOn && dmRes?.ok) {
        const nextDm = Math.max(0, Number(dmRes.data) || 0);
        if (prevDmRef.current !== null && nextDm > prevDmRef.current) {
          playNotificationSound("dm");
          playedDm = true;
        }
        prevDmRef.current = nextDm;
        useUi.getState().setDmUnread(nextDm);
      }

      if (inboxOn && inboxRes?.ok) {
        const nextInbox = Math.max(0, Number(inboxRes.data) || 0);
        if (prevInboxRef.current !== null && nextInbox > prevInboxRef.current && !playedDm) {
          playNotificationSound("notify");
        }
        prevInboxRef.current = nextInbox;
        useUi.getState().setUnread(nextInbox);
      }
    };

    void checkCounts();

    const timer = setInterval(() => {
      void checkCounts();
    }, POLL_MS);

    const onVisible = () => {
      if (!document.hidden) void checkCounts();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [userId, inboxOn, messagesOn, path]);

  return null;
}
