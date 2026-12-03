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

export function SignupForm({ next }: { next: string }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signUpWithGoogle() {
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
        return setError(body?.error ?? "Could not create your account. Try again.");
      }
      const data = (await res.json()) as { user?: SessionUser; admin?: boolean };
      if (data.user) {
        setUser(data.user, data.admin);
      }
      router.push(data.user?.onboarded ? next : `/welcome?next=${encodeURIComponent(next)}`);
      router.refresh();
    } catch (err) {
      console.error("Google sign-up failed:", err);
      setBusy(false);
      setError(firebaseAuthErrorText(err, "Could not create your account. Try again."));
    }
  }

  return (
    <div className="space-y-6">
      <p className="text-[14px] leading-5 text-text-2">
        Create your YapTok account with Google, then pick your username and confirm your birthday.
      </p>
      <FormError message={error} />
      <button type="button" disabled={busy} onClick={() => void signUpWithGoogle()} className="btn-primary w-full">
        {busy ? "Creating account" : "Continue with Google"}
      </button>
      <div className="flex items-center justify-between pt-2">
        <Link
          href={next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`}
          className="-ml-2 rounded px-2 py-2 text-[14px] font-medium text-[var(--link)] hover:bg-hover"
        >
          Sign in instead
        </Link>
        <Link href="/" className="text-[14px] text-text-2 hover:underline">
          Back home
        </Link>
      </div>
    </div>
  );
}
