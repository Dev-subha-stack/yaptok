"use client";

import { useState } from "react";
import { PaletteIcon } from "@/components/icons";
import { NotifySoundsToggle } from "@/components/settings/NotifySoundsToggle";
import type { ChatTheme } from "@/lib/social/chat-theme";
import { ChatThemeSheet } from "./ChatThemeSheet";

export function MessagesHeaderControls({ initialGlobalTheme }: { initialGlobalTheme: ChatTheme | null }) {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<ChatTheme | null>(initialGlobalTheme);

  return (
    <div className="flex items-center gap-2">
      <NotifySoundsToggle compact />
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Default chat theme"
        title="Customize chat theme"
        className="btn-ghost !h-9 gap-1.5 !px-3 text-[12.5px]"
      >
        <PaletteIcon className="h-4 w-4 text-[var(--brand)]" />
        <span>Chat theme</span>
      </button>
      {open && (
        <ChatThemeSheet
          onClose={() => setOpen(false)}
          currentTheme={theme}
          partnerId={null}
          partnerUsername={null}
          onApply={(next) => setTheme(next)}
        />
      )}
    </div>
  );
}
