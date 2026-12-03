"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { signOut as firebaseSignOut } from "firebase/auth";
import { accountErrorText, birthdateProblem, normalizeUsername } from "@/lib/accounts/validation";
import { callRpc } from "@/lib/social/client";
import { useSession } from "@/lib/store/session";
import { auth } from "@/src/lib/firebase.ts";
import { setMemoryToken } from "@/src/lib/client-token.ts";
import { BirthdayFields, birthdayValue, emptyBirthday } from "./BirthdayFields";
import { FieldNote, FormError, TextField } from "./fields";
import { useUsernameCheck, usernameNote } from "./useUsernameCheck";

export function WelcomeForm({ suggested, next }: { suggested: string; next: string }) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [username, setUsername] = useState(suggested);
  const [birthday, setBirthday] = useState(emptyBirthday);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(false);
  const status = useUsernameCheck(username, suggested);
  const birthdate = birthdayValue(birthday);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (status.state === "invalid" || status.state === "taken") return setError(usernameNote(status).error!);

    const problem = birthdateProblem(birthdate);
    if (problem && problem !== "too_young") return setError(accountErrorText(problem));

    setBusy(true);
    const cleanUsername = normalizeUsername(username);
    const res = await callRpc("complete_signup", {
      username: cleanUsername,
      birthdate,
    });
    if (!res.ok) {
      if (res.code === "too_young") {
        await callRpc("delete_account");
        setMemoryToken(null);
        setUser(null, false);
        await firebaseSignOut(auth).catch(() => {});
        await fetch("/api/auth/session", { method: "DELETE", credentials: "include" }).catch(() => {});
        setRefused(true);
        router.refresh();
        return;
      }
      setBusy(false);
      return setError(accountErrorText(res.code));
    }
    const prevUser = useSession.getState().user;
    if (prevUser) {
      setUser({ ...prevUser, username: cleanUsername, onboarded: true });
    }
    router.push(next);
    router.refresh();
  }

  if (refused) {
    return (
      <div role="alert" className="space-y-3 text-[14px] leading-5 text-text">
        <p className="font-medium">You must be 13 or older to use YapTok.</p>
        <p className="text-text-2">Your account has been deleted. You can still watch videos without one.</p>
      </div>
    );
  }

  const note = usernameNote(status);

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <TextField
        label="Username"
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={25}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        hint={note.hint}
        error={note.error}
      />
      <div>
        <BirthdayFields value={birthday} onChange={setBirthday} />
        <FieldNote hint="You must be 13 or older. Your birthday is never shown to anyone." />
      </div>
      <FormError message={error} />
      <div className="flex justify-end pt-4">
        <button type="submit" disabled={busy || !username || !birthdate} className="btn-primary">
          {busy ? "Saving" : "Continue"}
        </button>
      </div>
    </form>
  );
}
