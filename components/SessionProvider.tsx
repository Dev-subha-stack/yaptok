"use client";

import { useEffect } from "react";
import { onIdTokenChanged } from "firebase/auth";
import { useSession, type SessionUser, type SessionValues } from "@/lib/store/session";
import { auth } from "@/src/lib/firebase.ts";
import { setMemoryToken } from "@/src/lib/client-token.ts";

/**
 * Hands what the server read for this request to the browser store, keeps the
 * Firebase ID token synced in memory, and hydrates the client store when SSR
 * could not read the session cookie (e.g. third-party cookie restrictions).
 */
export function SessionProvider(props: SessionValues) {
  const setSession = useSession((s) => s.setSession);
  const setUser = useSession((s) => s.setUser);
  const { config, user, flags, admin, settings, mediaBase } = props;

  useEffect(() => {
    setSession({ config, user, flags, admin, settings, mediaBase });
  }, [config, user, flags, admin, settings, mediaBase, setSession]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onIdTokenChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setMemoryToken(null);
        return;
      }
      try {
        const token = await fbUser.getIdToken();
        if (!active) return;
        setMemoryToken(token);
        if (!useSession.getState().user) {
          const res = await fetch("/api/auth/session", {
            method: "GET",
            credentials: "include",
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok && active) {
            const data = (await res.json().catch(() => null)) as { user?: SessionUser | null; admin?: boolean } | null;
            if (data?.user) {
              setUser(data.user, data.admin);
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
