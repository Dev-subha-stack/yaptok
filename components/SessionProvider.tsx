"use client";

import { useEffect } from "react";
import { useSession, type SessionUser, type SessionValues } from "@/lib/store/session";
import { getMemoryToken } from "@/src/lib/client-token.ts";

/**
 * Hands the server-rendered session into the browser store. Neon Managed
 * Better Auth owns the primary HttpOnly session; this provider only refreshes
 * legacy Yapin sessions kept in the short-lived in-memory token store.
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
    const token = getMemoryToken();
    if (!token?.startsWith("yt1.")) return;

    void fetch("/api/auth/session", {
      method: "GET",
      credentials: "include",
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        if (!response.ok || !active) return;
        const data = (await response.json().catch(() => null)) as {
          user?: SessionUser | null;
          admin?: boolean;
        } | null;
        if (data?.user && active) setUser(data.user, data.admin);
      })
      .catch(() => {
        // Ignore a transient refresh failure; the server-rendered session remains authoritative.
      });

    return () => {
      active = false;
    };
  }, [setUser]);

  return null;
}
