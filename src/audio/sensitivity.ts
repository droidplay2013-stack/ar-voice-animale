import type { PreferenceStore } from '@/voice/hearingPreference';
import type { RoomSound } from './MicLevel';

const KEY = 'ar-voice-animals:effects-sensitivity';

/**
 * The default: the middle, where the ear is as it was tuned.
 *
 * It used to be the top, so the dial could only ever make the game deafer, and
 * a child whose blow was too gentle had nothing to turn: «الطفل ينفخ ولا تتحرك».
 * Below the middle is for a noisy room (`gate`); above it, for a quiet child
 * (`keenness`). The key is a new one, because a stored 1 used to mean this.
 *
 * **It has been 0.6 and 0.85, and both were wrong.** At 0.6 the gate demanded a
 * quarter of full scale before it heard anything, and the loudness meter sat
 * flat — the microphone looked dead. At 0.85 it still rescaled every reading
 * the game had been tuned on, and the four effects stopped behaving the way
 * they were measured to behave («حساسية المؤثرات خربت»).
 *
 * In the middle the gate is the identity: floor 0, no rescaling, every effect through
 * untouched. The game is exactly the game it was before this file existed, and
 * the dial is what it should always have been — something an adult reaches for
 * when the room is noisy, not something applied to every room in advance.
 *
 * A default that quietly changes a tuned instrument is a worse fault than the
 * noise it guards against: the noise is visible to whoever is in the room, and
 * the retuning is visible to nobody.
 */
export const DEFAULT_SENSITIVITY = 0.5;

/**
 * The quietest the gate can be set to demand, as a share of the running peak.
 *
 * From the middle of the dial up the gate is open. At the other end the gate asks for well over half of the loudest thing
 * the child has done, which no amount of background hum reaches.
 */
const MAX_GATE = 0.6;

/** How much harder than usual to listen: 0 up to the middle, 1 at the top. */
export function keenness(sensitivity: number): number {
  return Math.max(0, (Math.min(1, sensitivity) - DEFAULT_SENSITIVITY) / (1 - DEFAULT_SENSITIVITY));
}

function store(): PreferenceStore | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** Reads the stored sensitivity, 0 (muted) to 1 (wide open). */
export function readSensitivity(from: PreferenceStore | undefined = store()): number {
  try {
    const raw = from?.getItem(KEY);
    // **Checked for absence before conversion, and that is not pedantry.**
    // `Number(null)` is 0, and 0 is a finite number inside the range — so a
    // fresh install read its missing setting as *muted*, and the game would
    // have shipped deaf to every child who had never touched the slider.
    if (raw === null || raw === undefined || raw === '') return DEFAULT_SENSITIVITY;
    const stored = Number(raw);
    if (!Number.isFinite(stored) || stored < 0 || stored > 1) return DEFAULT_SENSITIVITY;
    return stored;
  } catch {
    return DEFAULT_SENSITIVITY;
  }
}

/** Remembers it. A refusing storage costs the memory and nothing else. */
export function writeSensitivity(value: number, to: PreferenceStore | undefined = store()): void {
  try {
    to?.setItem(KEY, String(Math.min(1, Math.max(0, value))));
  } catch {
    // Same as every other preference here: it still holds for this session.
  }
}

/** Nothing heard at all, for a muted microphone. */
const SILENT: RoomSound = Object.freeze({
  level: 0,
  clap: false,
  tongue: false,
  blow: 0,
  whistle: 0,
});

/**
 * The room, as the chosen sensitivity lets it through.
 *
 * **A gate, not a volume knob.** Turning the gain down would make a shout
 * quieter and leave the fan exactly where it was, proportionally — the letter
 * would still creep upward, just more slowly. What a noisy room needs is a
 * floor: below it nothing is heard at all, and above it the full range is still
 * available, so a child who means it still gets the letter to its full size.
 *
 * That is the same shape `BoardEar` and `MicLevel` already use for their own
 * noise floors; this one is the adult's, on top, and it is the only one that
 * can be moved while the game is running.
 *
 * `into` is written in place because this runs once a frame and the interface
 * it serves promises not to allocate much.
 */
export function gate(sound: RoomSound, sensitivity: number, into: Mutable<RoomSound>): RoomSound {
  if (sensitivity <= 0) return SILENT;

  const floor = Math.max(0, 1 - sensitivity / DEFAULT_SENSITIVITY) * MAX_GATE;
  const span = Math.max(0.001, 1 - floor);
  const scale = (value: number): number =>
    Math.min(1, Math.max(0, (value - floor) / span));

  // **Not judged by `level`, which counts only a voice.** It was, and since a
  // clap, a whistle and a breath are none of them voices, moving this dial at
  // all switched the three of them off. Each is now held against its own size.
  const open = (sound.loud ?? sound.level) >= floor;
  const struck = (sound.force ?? sound.loud ?? sound.level) >= floor;
  into.level = scale(sound.level);
  into.blow = open ? scale(sound.blow) : 0;
  into.whistle = open ? scale(sound.whistle) : 0;
  into.clap = struck && sound.clap;
  into.tongue = struck && sound.tongue;
  return into;
}

/** A `RoomSound` with its fields writable, for the frame-reused target. */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** A target for {@link gate} to write into. */
export function emptySound(): Mutable<RoomSound> {
  return { level: 0, clap: false, tongue: false, blow: 0, whistle: 0 };
}
