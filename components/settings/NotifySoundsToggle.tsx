"use client";

import { useEffect } from "react";
import { MutedIcon, VolumeIcon } from "@/components/icons";
import { playNotificationSound } from "@/lib/sound";
import { useUi } from "@/lib/store/ui";

export function NotifySoundsToggle({ compact = false }: { compact?: boolean }) {
  const notifySounds = useUi((s) => s.notifySounds);
  const setNotifySounds = useUi((s) => s.setNotifySounds);
  const syncNotifySounds = useUi((s) => s.syncNotifySounds);
  const showToast = useUi((s) => s.showToast);

  useEffect(() => {
    syncNotifySounds();
  }, [syncNotifySounds]);

  function toggle() {
    const next = !notifySounds;
    setNotifySounds(next);
    if (next) playNotificationSound("success", { force: true });
    showToast(next ? "Notification sounds on" : "Notification sounds off");
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggle}
        aria-label={notifySounds ? "Mute notification sounds" : "Enable notification sounds"}
        title={notifySounds ? "Notification sounds on" : "Notification sounds off"}
        aria-pressed={notifySounds}
        data-notify-sound-toggle
        className={`juicy-btn grid h-9 w-9 place-items-center rounded-full transition-colors ${
          notifySounds ? "text-text-2 hover:bg-hover hover:text-text" : "text-text-3 hover:bg-hover hover:text-text"
        }`}
      >
        {notifySounds ? <VolumeIcon className="h-[18px] w-[18px]" /> : <MutedIcon className="h-[18px] w-[18px]" />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={notifySounds}
      data-notify-sound-toggle
      className="btn-ghost !h-8 gap-1.5 !px-3 text-[12.5px]"
    >
      {notifySounds ? <VolumeIcon className="h-3.5 w-3.5 text-[var(--brand)]" /> : <MutedIcon className="h-3.5 w-3.5 text-text-3" />}
      <span>{notifySounds ? "Sounds on" : "Sounds off"}</span>
    </button>
  );
}
