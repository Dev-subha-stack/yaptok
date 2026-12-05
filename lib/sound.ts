export const NOTIFY_SOUNDS_KEY = "yaptok-notify-sounds";

export type NotificationSoundKind = "dm" | "notify" | "success";

let sharedCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedCtx;
}

export function readNotificationSoundsPref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(NOTIFY_SOUNDS_KEY) !== "off";
  } catch {
    return true;
  }
}

export function saveNotificationSoundsPref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(NOTIFY_SOUNDS_KEY, enabled ? "on" : "off");
  } catch {
    // Storage unavailable; session state still reflects preference.
  }
}

export function unlockNotificationAudio(): void {
  if (typeof window === "undefined" || unlockBound) return;
  unlockBound = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  };

  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = "sine",
) {
  const start = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/**
 * Plays a gentle, modern synthesized chime for incoming DMs or general activity
 * notifications without relying on external audio files.
 */
export function playNotificationSound(
  kind: NotificationSoundKind = "notify",
  options?: { force?: boolean },
): void {
  if (!options?.force && !readNotificationSoundsPref()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const run = () => {
    try {
      if (kind === "dm") {
        // Crisp two-note message pop (G5 -> B5)
        scheduleTone(ctx, 783.99, 0, 0.14, 0.12, "triangle");
        scheduleTone(ctx, 987.77, 0.075, 0.22, 0.14, "sine");
      } else if (kind === "success") {
        // Soft test chime (E5 -> A5)
        scheduleTone(ctx, 659.25, 0, 0.12, 0.11, "sine");
        scheduleTone(ctx, 880.0, 0.07, 0.2, 0.12, "sine");
      } else {
        // Warm three-note activity chime (A5 -> C#6 -> E6)
        scheduleTone(ctx, 880.0, 0, 0.12, 0.09, "sine");
        scheduleTone(ctx, 1108.73, 0.065, 0.14, 0.1, "sine");
        scheduleTone(ctx, 1318.51, 0.13, 0.22, 0.11, "triangle");
      }
    } catch {
      // Ignore audio hardware failures silently.
    }
  };

  if (ctx.state === "suspended") {
    void ctx.resume().then(run).catch(() => {});
  } else {
    run();
  }
}
