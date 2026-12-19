"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { accountErrorText } from "@/lib/accounts/validation";
import { callRpc } from "@/lib/social/client";
import { useSession } from "@/lib/store/session";
import { setMemoryToken } from "@/src/lib/client-token.ts";
import { deleteNeonAccount } from "@/app/auth/actions";

/** Delete account, with a confirmation step: type your username. */
export function DeleteAccount({
  username,
  disabled,
}: {
  username: string;
  disabled?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await callRpc("delete_account");
    if (!res.ok) {
      setBusy(false);
      return setError(accountErrorText(res.code));
    }
    const authDeletion = await deleteNeonAccount();
    if (authDeletion.error) {
      setBusy(false);
      return setError(authDeletion.error);
    }
    setMemoryToken(null);
    useSession.getState().setUser(null, false);
    await fetch("/api/auth/session", { method: "DELETE", credentials: "include" }).catch(() => {});
    router.push("/");
    router.refresh();
  }

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="btn-ghost !text-error disabled:opacity-50"
      >
        Delete account
      </button>
    );
  }

  return (
    <div role="alertdialog" aria-labelledby="delete-title" className="max-w-[440px] rounded-sm border border-divider p-4">
      <p id="delete-title" className="text-[14px] font-medium text-text">
        This cannot be undone.
      </p>
      <p className="mt-1 text-[14px] text-text-2">
        Type <strong className="text-text">{username}</strong> to confirm.
      </p>
      <input
        aria-label="Type your username to confirm"
        className="field mt-3"
        value={typed}
        autoCapitalize="none"
        onChange={(e) => setTyped(e.target.value)}
      />
      {error && <p role="alert" className="mt-2 text-[13px] text-error">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} className="btn-ghost">
          Cancel
        </button>
        <button
          type="button"
          disabled={busy || typed.trim().toLowerCase() !== username}
          onClick={remove}
          className="btn-danger"
        >
          {busy ? "Deleting" : "Delete account"}
        </button>
      </div>
    </div>
  );
}
