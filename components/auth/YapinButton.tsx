"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useSession, type SessionUser } from "@/lib/store/session";
import { setMemoryToken } from "@/src/lib/client-token.ts";

function YapinMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
      <path
        d="M12 3C6.9 3 3 6.5 3 11.1c0 2.4 1.1 4.5 2.9 6l-.8 3.4 3.5-1.7c1 .3 2.2.4 3.4.4 5.1 0 9-3.5 9-8.1S17.1 3 12 3Z"
        fill="currentColor"
      />
      <circle cx="9.2" cy="11.1" r="1.35" fill="#141519" />
      <circle cx="14.8" cy="11.1" r="1.35" fill="#141519" />
    </svg>
  );
}

export function YapinButton({
  next,
  disabled,
  label = "Continue with Yapin'",
  onError,
  onBusyChange,
}: {
  next: string;
  disabled?: boolean;
  label?: string;
  onError: (msg: string | null) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const router = useRouter();
  const setUser = useSession((s) => s.setUser);
  const [busy, setBusy] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const doneRef = useRef(false);

  function setLoading(val: boolean) {
    setBusy(val);
    onBusyChange?.(val);
  }

  useEffect(() => {
    const clearPoll = () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };

    const handleMessage = async (event: MessageEvent) => {
      const origin = event.origin;
      if (origin !== window.location.origin && !origin.endsWith(".run.app") && !origin.includes("localhost")) {
        return;
      }
      const data = event.data as
        | { type?: string; token?: string; user?: SessionUser; admin?: boolean; next?: string; error?: string }
        | undefined;
      if (!data || typeof data.type !== "string") return;

      if (data.type === "YAPIN_AUTH_ERROR") {
        doneRef.current = true;
        clearPoll();
        setLoading(false);
        onError(data.error || "Yapin' sign-in did not finish. Try again.");
        return;
      }

      if (data.type === "YAPIN_AUTH_SUCCESS" && data.token) {
        doneRef.current = true;
        clearPoll();
        try {
          setMemoryToken(data.token);
          const res = await fetch("/api/auth/session", {
            method: "POST",
            credentials: "include",
            headers: { Authorization: `Bearer ${data.token}` },
          });
          if (!res.ok) {
            const body = (await res.json().catch(() => null)) as { error?: string } | null;
            setMemoryToken(null);
            setLoading(false);
            onError(body?.error ?? "Yapin' sign-in did not finish. Try again.");
            return;
          }
          const verified = (await res.json()) as { user?: SessionUser; admin?: boolean };
          if (verified.user) {
            setUser(verified.user, verified.admin);
          } else if (data.user) {
            setUser(data.user, data.admin);
          }
          const dest =
            verified.user?.onboarded === false
              ? `/welcome?next=${encodeURIComponent(next)}`
              : verified.user?.onboarded
                ? next
                : data.next || next;
          router.push(dest);
          router.refresh();
        } catch {
          setMemoryToken(null);
          setLoading(false);
          onError("Yapin' sign-in did not finish. Try again.");
        }
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      clearPoll();
      window.removeEventListener("message", handleMessage);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, router, setUser]);

  async function startYapinOAuth() {
    if (busy || disabled) return;
    onError(null);
    doneRef.current = false;
    setLoading(true);
    try {
      const urlRes = await fetch(
        `/api/auth/yapin/url?next=${encodeURIComponent(next)}&origin=${encodeURIComponent(window.location.origin)}`,
        { credentials: "include", cache: "no-store" },
      );
      if (!urlRes.ok) {
        const body = (await urlRes.json().catch(() => null)) as { error?: string } | null;
        setLoading(false);
        return onError(body?.error ?? "Could not start Yapin' sign-in.");
      }
      const { url } = (await urlRes.json()) as { url: string };

      const width = 540;
      const height = 720;
      const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
      const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
      const popup = window.open(
        url,
        "yapin_oauth",
        `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
      );

      if (!popup) {
        setLoading(false);
        return onError("Your browser blocked the Yapin' sign-in popup. Allow popups for this site and try again.");
      }
      popupRef.current = popup;
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => {
        if (!doneRef.current && popupRef.current && popupRef.current.closed) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          setLoading(false);
        }
      }, 450);
    } catch {
      setLoading(false);
      onError("Could not start Yapin' sign-in. Try again.");
    }
  }

  return (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={() => void startYapinOAuth()}
      data-yapin-login
      className="juicy-btn flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full border border-divider bg-hover px-4 text-[14px] font-semibold text-text transition-colors hover:border-[var(--brand)]/50 hover:bg-active disabled:pointer-events-none disabled:opacity-60"
    >
      <YapinMark className="h-[18px] w-[18px] text-[#ff6b4a]" />
      <span className="whitespace-nowrap">{busy ? "Connecting to Yapin'..." : label}</span>
    </button>
  );
}
