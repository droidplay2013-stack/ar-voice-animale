import type { PreferenceStore } from '@/voice/hearingPreference';

/**
 * Where the game's ears for *effects* are, as an adult's choice.
 *
 * Deliberately the same shape as `hearingPreference`, down to the defensive
 * reads: this is the second setting of its kind and the page now has two
 * switches that must look and behave alike, so the second one is a copy of the
 * first rather than a fresh opinion about how settings work.
 *
 * **The two are not better and worse.**
 *
 *  - **`phone`** — the phone's own microphone. Nothing to buy, nothing to
 *    plug in, and a real FFT behind it, so it separates the four noises on
 *    their spectrum. Its limit is not accuracy: on Android the browser will
 *    not let `SpeechRecognition` and `getUserMedia` hold the microphone at
 *    once, so with the on-device speech engine the effects are simply off.
 *  - **`board`** — an Arduino with a sound sensor, over USB. Needs a board, a
 *    cable, and a browser with Web Serial, which in practice means a computer
 *    rather than a phone. In exchange the phone's microphone stays free and
 *    the noises work whichever speech engine is listening.
 *  - **`simulated`** — the board's own arithmetic, with the phone's microphone
 *    standing in for the sound sensor and the ADC. `ArduinoLoop` is the
 *    sketch's `loop()` ported line for line, so the *board* is what
 *    understands the room; the microphone only converts. It hears the child,
 *    unlike a scripted stand-in, so the four effects really work with nothing
 *    bought. Two limits, stated plainly: it is the sketch's arithmetic and not
 *    its machine code, and because the samples are the phone's, the Android
 *    conflict above is unchanged — the division of labour is logical here and
 *    becomes physical only with a real board.
 *
 * `phone` is the default and should stay it. It is the only one of the three
 * that needs nothing of anybody.
 */
export type RoomSenseSource = 'phone' | 'board' | 'simulated';

const KEY = 'ar-voice-animals:room-sense';

/** The default, and what an unreadable or nonsense stored value falls back to. */
export const DEFAULT_SOURCE: RoomSenseSource = 'phone';

function store(): PreferenceStore | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

function known(value: string | null): value is RoomSenseSource {
  return value === 'phone' || value === 'board' || value === 'simulated';
}

export function readRoomSenseSource(
  from: PreferenceStore | undefined = store(),
): RoomSenseSource {
  try {
    const stored = from?.getItem(KEY) ?? null;
    return known(stored) ? stored : DEFAULT_SOURCE;
  } catch {
    return DEFAULT_SOURCE;
  }
}

export function writeRoomSenseSource(
  source: RoomSenseSource,
  to: PreferenceStore | undefined = store(),
): void {
  try {
    to?.setItem(KEY, source);
  } catch {
    // Same as the hearing switch: a refused storage costs the memory of the
    // choice and nothing else. It still holds for this session.
  }
}

/**
 * The names shown to the adult.
 *
 * Engineering names, as the hearing switch uses — «سمّه بشكل علمي» applies
 * here too, and «Web Serial» is a thing somebody can look up while «الطريقة
 * الجديدة» is not. `detail` is shown only for the side that is live.
 */
/**
 * Whether the chosen source takes the phone's own microphone.
 *
 * **The single reason this function exists.** Android refuses to let
 * `SpeechRecognition` and `getUserMedia` hold the microphone at once, so the
 * dog mode — whose whole point is being spoken to — cannot open the phone's
 * ears while Android's own recogniser is listening. That is a fact about the
 * *phone*, not about hearing noises: a board hears the room over a serial
 * cable and a simulated one hears nothing at all, so neither has anything to
 * contend with, and the gate must not apply to them. Without this, choosing a
 * board changes the setting and nothing else, which is the opposite of what
 * the board is for.
 */
export function usesThePhoneMicrophone(
  source: RoomSenseSource = readRoomSenseSource(),
): boolean {
  // **Not `=== 'phone'`, and the difference is the dog mode.** The simulated
  // board does its own arithmetic but it still reads the phone's microphone to
  // get samples at all, so it contends for the device exactly as the phone
  // source does. Only a real board, on a microphone of its own at the end of a
  // cable, is free of it.
  return source !== 'board';
}

export const SOURCE_LABELS: Readonly<
  Record<RoomSenseSource, { where: string; name: string; detail: string }>
> = Object.freeze({
  phone: {
    where: 'ميكروفون الجهاز',
    name: 'Web Audio API',
    detail: 'لا يحتاج شيئاً، لكنّه يتنازل عن الميكروفون للتعرّف على الكلام على أندرويد.',
  },
  board: {
    where: 'لوحة أردوينو',
    name: 'Web Serial API',
    detail: 'ميكروفون مستقلّ، فتعمل المؤثّرات مع أيّ محرّك تعرّف. يحتاج لوحة وكابلاً وحاسوباً.',
  },
  simulated: {
    where: 'أردوينو محاكى',
    name: 'حساب السكتش نفسه',
    detail: 'حساب اللوحة نفسه يعمل على ميكروفون الجهاز، فتعمل المؤثّرات الأربع بلا عتاد.',
  },
});
