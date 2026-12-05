"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createUserWithEmailAndPassword, signInWithPopup, type UserCredential } from "firebase/auth";
import { firebaseAuthErrorText } from "@/lib/accounts/firebase-error";
import { PASSWORD_MIN } from "@/lib/accounts/validation";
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

export function SignupForm({ next }: { next: string }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [busyMode, setBusyMode] = useState<"idle" | "google" | "yapin" | "email">("idle");
  const [error, setError] = useState<string | null>(null);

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
      setError(body?.error ?? "Could not create your account. Try again.");
      return;
    }
    const data = (await res.json()) as { user?: SessionUser; admin?: boolean };
    if (data.user) {
      setUser(data.user, data.admin);
    }
    router.push(data.user?.onboarded ? next : `/welcome?next=${encodeURIComponent(next)}`);
    router.refresh();
  }

  async function signUpWithGoogle() {
    setBusyMode("google");
    setError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      await finishFirebaseSession(cred);
    } catch (err) {
      console.error("Google sign-up failed:", err);
      setBusyMode("idle");
      setError(firebaseAuthErrorText(err, "Could not create your account. Try again."));
    }
  }

  async function signUpWithEmail(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return setError("Enter your email address.");
    if (password.length < PASSWORD_MIN) {
      return setError(`Use a password with at least ${PASSWORD_MIN} characters.`);
    }
    if (password !== confirm) {
      return setError("Passwords do not match.");
    }

    setBusyMode("email");
    try {
      const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
      await finishFirebaseSession(cred);
    } catch (err) {
      console.error("Email sign-up failed:", err);
      setBusyMode("idle");
      setError(firebaseAuthErrorText(err, "Could not create your account. Try again."));
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void signUpWithGoogle()}
          className="juicy-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border border-divider bg-hover px-4 text-[14px] font-semibold text-text transition-colors hover:bg-active disabled:pointer-events-none disabled:opacity-60"
        >
          <GoogleMark />
          <span className="whitespace-nowrap">
            {busyMode === "google" ? "Creating account..." : "Continue with Google"}
          </span>
        </button>
        <YapinButton
          next={next}
          disabled={busy && busyMode !== "yapin"}
          onError={setError}
          onBusyChange={(val) => setBusyMode(val ? "yapin" : "idle")}
        />
      </div>

      <OrDivider />

      <form onSubmit={(e) => void signUpWithEmail(e)} className="space-y-4" noValidate>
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
        <TextField
          label="Password"
          type={showPass ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={PASSWORD_MIN}
          disabled={busy}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={`At least ${PASSWORD_MIN} characters.`}
        />
        <div className="space-y-1.5">
          <TextField
            label="Confirm password"
            type={showPass ? "text" : "password"}
            autoComplete="new-password"
            required
            disabled={busy}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          <div className="px-1 text-[12px]">
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="text-text-2 hover:text-text"
            >
              {showPass ? "Hide passwords" : "Show passwords"}
            </button>
          </div>
        </div>

        <FormError message={error} />

        <button type="submit" disabled={busy} className="btn-primary h-11 w-full">
          {busyMode === "email" ? "Creating account..." : "Create account"}
        </button>
      </form>

      <div className="flex items-center justify-between pt-1">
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
