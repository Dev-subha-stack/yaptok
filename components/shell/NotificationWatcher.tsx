"use client";

import { useEffect, useRef } from "react";
import { callRpc } from "@/lib/social/client";
import { playNotificationSound, unlockNotificationAudio } from "@/lib/sound";
import { useSession } from "@/lib/store/session";
import { useUi } from "@/lib/store/ui";

const POLL_MS = 12_000;

/**
 * Keeps inbox & DM unread counts fresh across the whole app and plays
 * notification sounds whenever new DMs or activity notifications arrive.
 */
export function NotificationWatcher() {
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
      const res = await callRpc<{ inbox?: number; dm?: number }>("unread_counts", {
        inbox: inboxOn,
        dm: messagesOn,
      });
      if (cancelled || !res.ok || !res.data) return;

      let playedDm = false;
      if (messagesOn) {
        const nextDm = Math.max(0, Number(res.data.dm) || 0);
        if (prevDmRef.current !== null && nextDm > prevDmRef.current) {
          playNotificationSound("dm");
          playedDm = true;
        }
        prevDmRef.current = nextDm;
        if (useUi.getState().dmUnread !== nextDm) {
          useUi.getState().setDmUnread(nextDm);
        }
      }

      if (inboxOn) {
        const nextInbox = Math.max(0, Number(res.data.inbox) || 0);
        if (prevInboxRef.current !== null && nextInbox > prevInboxRef.current && !playedDm) {
          playNotificationSound("notify");
        }
        prevInboxRef.current = nextInbox;
        if (useUi.getState().unread !== nextInbox) {
          useUi.getState().setUnread(nextInbox);
        }
      }
    };

    void checkCounts();

    const timer = setInterval(() => {
      void checkCounts();
    }, POLL_MS);

    const onVisible = () => {
      if (!document.hidden) void checkCounts();
    };
    const onRefresh = () => {
      void checkCounts();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("yaptok:unread-refresh", onRefresh);

    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("yaptok:unread-refresh", onRefresh);
    };
  }, [userId, inboxOn, messagesOn]);

  return null;
}
