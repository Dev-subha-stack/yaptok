import { create } from "zustand";
import type { CustomEmojiItem } from "@/lib/rich/tokens";
import { callRpc } from "@/lib/social/client";

type EmojiStore = {
  ownerId: string | null;
  items: CustomEmojiItem[];
  loaded: boolean;
  loading: boolean;
  error: string | null;
  load: (ownerId?: string | null, force?: boolean) => Promise<void>;
  addEmoji: (emoji: CustomEmojiItem) => void;
  removeEmoji: (id: string) => void;
  reset: () => void;
};

export const useEmojis = create<EmojiStore>((set, get) => ({
  ownerId: null,
  items: [],
  loaded: false,
  loading: false,
  error: null,
  load: async (ownerId = null, force = false) => {
    const state = get();
    const sameOwner = ownerId === null || state.ownerId === ownerId;
    if (state.loading && sameOwner) return;
    if (state.loaded && sameOwner && !force) return;
    set({ ownerId, loading: true, error: null });
    const res = await callRpc<unknown>("available_emojis", {});
    if (!res.ok) {
      set({ loading: false, error: res.code === "not_signed_in" ? null : "Could not load custom emojis." });
      return;
    }
    const raw = Array.isArray(res.data) ? res.data : [];
    const items: CustomEmojiItem[] = [];
    for (const row of raw) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      if (typeof r.id !== "string" || typeof r.shortcode !== "string" || typeof r.imageUrl !== "string") continue;
      items.push({
        id: r.id,
        shortcode: r.shortcode,
        imageUrl: r.imageUrl,
        creatorId: String(r.creatorId ?? ""),
        creatorUsername: String(r.creatorUsername ?? ""),
        creatorDisplayName: String(r.creatorDisplayName ?? r.creatorUsername ?? ""),
        mine: r.mine === true,
      });
    }
    set({ ownerId, items, loaded: true, loading: false, error: null });
  },
  addEmoji: (emoji) =>
    set((s) => ({
      items: [emoji, ...s.items.filter((x) => x.id !== emoji.id)],
      loaded: true,
    })),
  removeEmoji: (id) =>
    set((s) => ({
      items: s.items.filter((x) => x.id !== id),
    })),
  reset: () => set({ ownerId: null, items: [], loaded: false, loading: false, error: null }),
}));
