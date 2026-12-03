"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { signInWithPopup } from "firebase/auth";
import { firebaseAuthErrorText } from "@/lib/accounts/firebase-error";
import { useSession, type SessionUser } from "@/lib/store/session";
import { auth, googleAuthProvider } from "@/src/lib/firebase.ts";
import { setMemoryToken } from "@/src/lib/client-token.ts";
import { FormError } from "./fields";

export function LoginForm({ next, initialError }: { next: string; initialError?: string | null }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);

  async function signInWithGoogle() {
    setBusy(true);
    setError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const token = await cred.user.getIdToken();
      setMemoryToken(token);

      const res = await fetch("/api/auth/session", {
        method: "POST",
        credentials: "include",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setMemoryToken(null);
        setBusy(false);
        return setError(body?.error ?? "Sign in did not finish. Try again.");
      }
      const data = (await res.json()) as { user?: SessionUser; admin?: boolean };
      if (data.user) {
        setUser(data.user, data.admin);
      }
      router.push(data.user?.onboarded ? next : `/welcome?next=${encodeURIComponent(next)}`);
      router.refresh();
    } catch (err) {
      console.error("Google sign-in failed:", err);
      setBusy(false);
      setError(firebaseAuthErrorText(err, "Sign in did not finish. Try again."));
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-[14px] leading-5 text-text-2">
        Sign in with your Google account to like clips, follow creators, comment, and upload.
      </p>
      <FormError message={error} />
      <button type="button" disabled={busy} onClick={() => void signInWithGoogle()} className="btn-primary w-full">
        {busy ? "Signing in" : "Continue with Google"}
      </button>
      <div className="flex items-center justify-between pt-2">
        <Link
          href={next === "/" ? "/signup" : `/signup?next=${encodeURIComponent(next)}`}
          className="-ml-2 rounded px-2 py-2 text-[14px] font-medium text-[var(--link)] hover:bg-hover"
        >
          Create account
        </Link>
        <Link href="/" className="text-[14px] text-text-2 hover:underline">
          Back home
        </Link>
      </div>
    </div>
  );
}
