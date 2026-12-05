"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { useSession, type SessionUser } from "@/lib/store/session";
import { auth } from "@/src/lib/firebase.ts";
import { getMemoryToken, setMemoryToken } from "@/src/lib/client-token.ts";
import { FormSkeleton } from "./AuthCard";
import { WelcomeForm } from "./WelcomeForm";

/**
 * Fallback for /welcome when the server did not receive a session cookie
 * (for example when third-party cookies are restricted in an embedded frame).
 */
export function WelcomeGateClient({ next }: { next: string }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [suggested, setSuggested] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadFromToken(token: string): Promise<boolean> {
      const res = await fetch("/api/auth/session", {
        method: "GET",
        credentials: "include",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return false;
      const data = (await res.json()) as { user?: SessionUser | null; admin?: boolean };
      if (!active || !data.user) return false;
      setUser(data.user, data.admin);
      if (data.user.onboarded) {
        router.replace(next);
        return true;
      }
      setSuggested(data.user.username);
      return true;
    }

    const mem = getMemoryToken();
    if (mem && mem.startsWith("yt1.")) {
      void loadFromToken(mem).then((ok) => {
        if (active && !ok) router.replace("/login?next=/welcome");
      });
      return () => {
        active = false;
      };
    }

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        router.replace("/login?next=/welcome");
        return;
      }
      try {
        const token = await fbUser.getIdToken();
        if (!active) return;
        setMemoryToken(token);
        const ok = await loadFromToken(token);
        if (active && !ok) router.replace("/login?next=/welcome");
      } catch {
        if (active) router.replace("/login?next=/welcome");
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [next, router, setUser]);

  if (!suggested) return <FormSkeleton />;
  return <WelcomeForm suggested={suggested} next={next} />;
}
