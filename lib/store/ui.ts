import { create } from "zustand";
import { readMutedPref } from "@/lib/feed/gestures";
import { applyTheme, readTheme, type Theme } from "@/lib/theme";

const SOUND_KEY = "yaptok-sound";

type UiState = {
  theme: Theme;
  /** Clips start unmuted by default unless muted explicitly or temporarily blocked by browser autoplay policy. */
  muted: boolean;
  /** True when the browser blocked unmuted autoplay prior to first user interaction. */
  autoplayBlocked: boolean;
  syncTheme: () => void;
  setTheme: (theme: Theme) => void;
  /** The person's choice: remembered on this device for the next visit. */
  setMuted: (muted: boolean) => void;
  /** Reads the remembered choice. Called once when the feed shows. */
  syncSound: () => void;
  /** The browser refused sound without a tap: mute temporarily without overwriting user preference. */
  soundBlocked: () => void;
  /** Re-enables sound automatically on the user's first gesture after browser autoplay block. */
  resumeUnmuted: () => void;
  /** Unread things in the inbox, for the dot in the navigation. */
  unread: number;
  setUnread: (unread: number) => void;
  /** Unread direct messages, for the Messages nav badge. */
  dmUnread: number;
  setDmUnread: (dmUnread: number) => void;
  /** A short message at the bottom of the screen, gone after a few seconds. */
  toast: string | null;
  showToast: (text: string | null) => void;
};

export const useUi = create<UiState>((set) => ({
  theme: "dark",
  muted: false,
  autoplayBlocked: false,
  syncTheme: () => set({ theme: readTheme() }),
  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
  },
  setMuted: (muted) => {
    try {
      localStorage.setItem(SOUND_KEY, muted ? "off" : "on");
    } catch {
      // Storage blocked: the choice still holds for this page.
    }
    set({ muted, autoplayBlocked: false });
  },
  syncSound: () => {
    try {
      set({ muted: readMutedPref(localStorage.getItem(SOUND_KEY)), autoplayBlocked: false });
    } catch {
      // Storage blocked: stay unmuted by default.
    }
  },
  soundBlocked: () => set({ muted: true, autoplayBlocked: true }),
  resumeUnmuted: () => set({ muted: false, autoplayBlocked: false }),
  unread: 0,
  setUnread: (unread) => set({ unread }),
  dmUnread: 0,
  setDmUnread: (dmUnread) => set({ dmUnread }),
  toast: null,
  showToast: (toast) => set({ toast }),
}));
