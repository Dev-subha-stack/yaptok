"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { accountErrorText, birthdateProblem, normalizeUsername } from "@/lib/accounts/validation";
import { callRpc } from "@/lib/social/client";
import { useSession } from "@/lib/store/session";
import { setMemoryToken } from "@/src/lib/client-token.ts";
import { deleteNeonAccount } from "@/app/auth/actions";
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

 ¶»§q«^