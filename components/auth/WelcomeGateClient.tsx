"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession, type SessionUser } from "@/lib/store/session";
import { getMemoryToken } from "@/src/lib/client-token.ts";
import { FormSkeleton } from "./AuthCard";
import { WelcomeForm } from "./WelcomeForm";

/**
 * Fallback for /welcome when an embedded browser did not forward the Neon
 * session cookie. Yapin's signed token remains a supported alternate login.
 */
export function WelcomeGateClient({ next }: { next: string }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [suggested, setSuggested] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadSession(token?: string): Promise<boolean> {
      const res = await fetch("/api/auth/session", {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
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

    const token = getMemoryToken();
    void loadSession(token?.startsWith("yt1.") ? token : undefined).then((ok) => {
      if (active && !ok) router.replace("/login?next=/welcome");
    }).catch(() => {
      if (active) router.replace("/login?next=/welcome");
    });

    return () => {
      active = false;
    };
  }, [next, router, setUser]);

  if (!suggested) return <FormSkeleton />;
  return <WelcomeForm suggested={suggested} next={next} />;
}
