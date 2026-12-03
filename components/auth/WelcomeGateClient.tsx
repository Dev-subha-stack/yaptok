"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { useSession, type SessionUser } from "@/lib/store/session";
import { auth } from "@/src/lib/firebase.ts";
import { setMemoryToken } from "@/src/lib/client-token.ts";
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
        const res = await fetch("/api/auth/session", {
          method: "GET",
          credentials: "include",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          router.replace("/login?next=/welcome");
          return;
        }
        const data = (await res.json()) as { user?: SessionUser | null; admin?: boolean };
        if (!active) return;
        if (!data.user) {
          router.replace("/login?next=/welcome");
          return;
        }
        setUser(data.user, data.admin);
        if (data.user.onboarded) {
          router.replace(next);
          return;
        }
        setSuggested(data.user.username);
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
