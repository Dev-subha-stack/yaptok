"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, type UserCredential } from "firebase/auth";
import { firebaseAuthErrorText } from "@/lib/accounts/firebase-error";
import { useSession, type SessionUser } from "@/lib/store/session";
import { auth, googleAuthProvider } from "@/src/lib/firebase.ts";
import { setMemoryToken } from "@/src/lib/client-token.ts";
import { FormError, OrDivider, TextField } from "./fields";
import { YapinButton } from "./YapinButton";

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.31-2.04 3.02l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.48 0-.72-.06-1.41-.19-2.08H12z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.75 0 5.05-.91 6.74-2.47l-3.3-2.56c-.91.61-2.08.97-3.44.97-2.64 0-4.88-1.78-5.68-4.18H2.91v2.64A10 10 0 0 0 12 22z"
      />
      <path
        fill="#4A90E2"
        d="M6.32 13.76A6 6 0 0 1 6 12c0-.61.11-1.2.32-1.76V7.6H2.91A10 10 0 0 0 2 12c0 1.61.39 3.13 1.07 4.4l3.25-2.64z"
      />
      <path
        fill="#FBBC05"
        d="M12 6.06c1.5 0 2.84.51 3.9 1.52l2.92-2.92C17.04 2.99 14.74 2 12 2A10 10 0 0 0 2.91 7.6l3.41 2.64C7.12 7.84 9.36 6.06 12 6.06z"
      />
    </svg>
  );
}

export function LoginForm({ next, initialError }: { next: string; initialError?: string | null }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [busyMode, setBusyMode] = useState<"idle" | "google" | "yapin" | "email" | "reset">("idle");
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [notice, setNotice] = useState<string | null>(null);

  const busy = busyMode !== "idle";

  async function finishFirebaseSession(cred: UserCredential) {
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
      setBusyMode("idle");
      setError(body?.error ?? "Sign in did not finish. Try again.");
      return;
    }
    const data = (await res.json()) as { user?: SessionUser; admin?: boolean };
    if (data.user) {
      setUser(data.user, data.admin);
    }
    router.push(data.user?.onboarded ? next : `/welcome?next=${encodeURIComponent(next)}`);
    router.refresh();
  }

  async function signInWithGoogle() {
    setBusyMode("google");
    setError(null);
    setNotice(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await finishFirebaseSession(cred);
    } catch (err) {
      console.error("Google sign-in failed:", err);
      setBusyMode("idle");
      setError(firebaseAuthErrorText(err, "Sign in did not finish. Try again."));
    }
  }

  async function signInWithEmail(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return setError("Enter your email address.");
    if (!password) return setError("Enter your password.");

    setBusyMode("email");
    try {
      const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      await finishFirebaseSession(cred);
    } catch (err) {
      console.error("Email sign-in failed:", err);
      setBusyMode("idle");
      setError(firebaseAuthErrorText(err, "Sign in did not finish. Try again."));
    }
  }

  async function resetPassword() {
    setError(null);
    setNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      return setError("Enter your email address first to reset your password.");
    }
    setBusyMode("reset");
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setBusyMode("idle");
      setNotice(`Password reset link sent to ${trimmedEmail}.`);
    } catch (err) {
      setBusyMode("idle");
      setError(firebaseAuthErrorText(err, "Could not send password reset email."));
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void signInWithGoogle()}
          className="juicy-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border border-divider bg-hover px-4 text-[14px] font-semibold text-text transition-colors hover:bg-active disabled:pointer-events-none disabled:opacity-60"
        >
          <GoogleMark />
          <span className="whitespace-nowrap">
            {busyMode === "google" ? "Signing in with Google..." : "Continue with Google"}
          </span>
        </button>
        <YapinButton
          next={next}
          disabled={busy && busyMode !== "yapin"}
          onError={(msg) => {
            setNotice(null);
            setError(msg);
          }}
          onBusyChange={(val) => setBusyMode(val ? "yapin" : "idle")}
        />
      </div>

      <OrDivider />

      <form onSubmit={(e) => void signInWithEmail(e)} className="space-y-4" noValidate>
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          disabled={busy}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="space-y-1.5">
          <TextField
            label="Password"
            type={showPass ? "text" : "password"}
            autoComplete="current-password"
            required
            disabled={busy}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <div className="flex items-center justify-between px-1 text-[12px]">
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="text-text-2 hover:text-text"
            >
              {showPass ? "Hide password" : "Show password"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void resetPassword()}
              className="text-[var(--link)] hover:underline disabled:opacity-60"
            >
              {busyMode === "reset" ? "Sending reset..." : "Forgot password?"}
            </button>
          </div>
        </div>

        <FormError message={error} />
        {notice && (
          <p role="status" className="rounded-sm bg-hover px-3 py-2 text-[13px] text-[var(--ok)]">
            {notice}
          </p>
        )}

        <button type="submit" disabled={busy} className="btn-primary h-11 w-full">
          {busyMode === "email" ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="flex items-center justify-between pt-1">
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
