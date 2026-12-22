import type { PreferenceStore } from '@/voice/hearingPreference';

const KEY = 'ar-voice-animals:camera-dim';

/**
 * Untouched by default.
 *
 * The camera picture is the room the child is in, and darkening it is a thing
 * to ask for rather than a thing to arrive to. A game that opened with the
 * world dimmed would look broken on the one device whose camera is already
 * dark.
 */
export const DEFAULT_DIM = 0;

function store(): PreferenceStore | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** How far the camera picture is darkened, 0 to 1. */
export function readCameraDim(from: PreferenceStore | undefined = store()): number {
  try {
    const raw = from?.getItem(KEY);
    // Absence checked before conversion: `Number(null)` is 0, which here
    // happens to be the default — but it is the default by accident, and the
    // next person to change the default would be caught by it.
    if (raw === null || raw === undefined || raw === '') return DEFAULT_DIM;
    const stored = Number(raw);
    if (!Number.isFinite(stored) || stored < 0 || stored > 1) return DEFAULT_DIM;
    return stored;
  } catch {
    return DEFAULT_DIM;
  }
}

/** Remembers it, so a bright room is dealt with once. */
export function writeCameraDim(value: number, to: PreferenceStore | undefined = store()): void {
  try {
    to?.setItem(KEY, String(Math.min(1, Math.max(0, value))));
  } catch {
    // It still holds for this session.
  }
}
