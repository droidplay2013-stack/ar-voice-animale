import type { PreferenceStore } from '@/voice/hearingPreference';

const KEY = 'ar-voice-animals:scene-scale';

/**
 * How big the whole scene stands, as a multiple of its designed size.
 *
 * **One number, three hands on it.** The sizing panel's «حجم المشهد كله»
 * slider, a two-finger pinch on the screen, and the automatic fit that happens
 * when a surface is tapped all set the same value — so the adult who nudges the
 * slider and the child who pinches are not fighting over two different scales,
 * and whichever moved last is what is on the table.
 *
 * Applied at the **stage**, not inside each mode. It used to be applied to the
 * drawing mode's own group, which meant the dial did nothing in the dog's mode,
 * nothing in either letter quiz, and nothing in the party — «أريد للتحكم
 * بالأحجام أن يعمل بشكل live في كل المراحل». A scale that reaches the stage
 * reaches everything standing on it, in every mode, now and in any mode added
 * later, with no mode having to know it exists.
 */
export const DEFAULT_SCENE_SCALE = 1;

/**
 * The ends of the range, and why they are where they are.
 *
 * A seven-centimetre genie at a fifth of its size is 1.4 cm: a speck on a desk,
 * and under the resolution the dust is drawn at. At four times it is 28 cm,
 * which is already taller than the gap between a child's eyes and their own
 * table. Beyond either end there is nothing to see, so the pinch stops there
 * rather than letting a child scroll the scene into invisibility and conclude
 * the game is broken.
 */
export const MIN_SCENE_SCALE = 0.2;
export const MAX_SCENE_SCALE = 4;

/** Holds a scale inside the range it is worth being in. */
export function clampSceneScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SCENE_SCALE;
  return Math.min(MAX_SCENE_SCALE, Math.max(MIN_SCENE_SCALE, value));
}

function store(): PreferenceStore | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** Reads the stored scale. A fresh install is the designed size. */
export function readSceneScale(from: PreferenceStore | undefined = store()): number {
  try {
    const raw = from?.getItem(KEY);
    // Absence checked before conversion: `Number(null)` is 0, which would clamp
    // to the minimum and open every fresh install on a scene the size of a
    // grain of rice.
    if (raw === null || raw === undefined || raw === '') return DEFAULT_SCENE_SCALE;
    const stored = Number(raw);
    if (!Number.isFinite(stored)) return DEFAULT_SCENE_SCALE;
    return clampSceneScale(stored);
  } catch {
    return DEFAULT_SCENE_SCALE;
  }
}

/** Remembers it. A refusing storage costs the memory and nothing else. */
export function writeSceneScale(value: number, to: PreferenceStore | undefined = store()): void {
  try {
    to?.setItem(KEY, String(clampSceneScale(value)));
  } catch {
    // It still holds for this session, which is the part that matters.
  }
}
