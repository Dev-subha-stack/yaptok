"use client";

import { useEffect, useRef } from "react";
import { onIdTokenChanged } from "firebase/auth";
import { useSession, type SessionUser, type SessionValues } from "@/lib/store/session";
import { auth } from "@/src/lib/firebase.ts";
import { getMemoryToken, setMemoryToken } from "@/src/lib/client-token.ts";

/**
 * Hands what the server read for this request to the browser store, keeps the
 * Firebase ID token (or signed Yapin' session token) synced in memory, and
 * refreshes the HttpOnly session cookie so media and RPC requests stay signed in.
 */
export function SessionProvider(props: SessionValues) {
  const setSession = useSession((s) => s.setSession);
  const setUser = useSession((s) => s.setUser);
  const { config, user, flags, admin, settings, mediaBase } = props;
  const lastSyncedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    setSession({ config, user, flags, admin, settings, mediaBase });
  }, [config, user, flags, admin, settings, mediaBase, setSession]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
      if (!fbUser) {
        const mem = getMemoryToken();
        if (mem && mem.startsWith("yt1.")) {
          if (!useSession.getState().user) {
            try {
              const res = await fetch("/api/auth/session", {
                method: "GET",
                credentials: "include",
                headers: { Authorization: `Bearer ${mem}` },
              });
              if (res.ok && active) {
                const data = (await res.json().catch(() => null)) as { user?: SessionUser | null; admin?: boolean } | null;
                if (data?.user) setUser(data.user, data.admin);
              }
            } catch {
              // ignore transient check failures
            }
          }
          return;
        }
        lastSyncedTokenRef.current = null;
        setMemoryToken(null);
        return;
      }
      try {
        const token = await fbUser.getIdToken();
        if (!active) return;
        setMemoryToken(token);
        const needsUser = !useSession.getState().user;
        if (!needsUser && lastSyncedTokenRef.current === null) {
          lastSyncedTokenRef.current = token;
          return;
        }
        if (needsUser || lastSyncedTokenRef.current !== token) {
          const res = await fetch("/api/auth/session", {
            method: "POST",
            credentials: "include",
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok && active) {
            lastSyncedTokenRef.current = token;
            if (needsUser) {
              const data = (await res.json().catch(() => null)) as { user?: SessionUser | null; admin?: boolean } | null;
              if (data?.user) {
                setUser(data.user, data.admin);
              }
            }
          }
        }
      } catch {
        if (active) setMemoryToken(null);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [setUser]);

  return null;
}
