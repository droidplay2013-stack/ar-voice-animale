import type { PreferenceStore } from '@/voice/hearingPreference';

/**
 * Which of the three inputs the **demonstration** runs on, as an adult's choice.
 *
 * **Not the game's ears.** `chooseRoomSense` ignores this entirely and returns
 * the phone's microphone, because the one round where a board was allowed to
 * decide the four effects cost a laptop its letter and a phone its effects.
 * What this moves is the bench on the start page, the circuit drawing, and the
 * simulator's picture — all three of which are worth showing, and none of which
 * a child's game depends on.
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
 * The names shown to the adult, in plain words.
 *
 * **These were engineering names and they were asked to stop being.** The
 * hearing switch is named «بشكل علمي» because an adult choosing between two
 * speech recognisers benefits from a term they can look up. This switch is not
 * that: it is three pieces of equipment, and «Web Audio API» under
 * «ميكروفون الجهاز» told a parent nothing they did not already know from the
 * word «ميكروفون». So `name` is now what the thing *needs* — nothing, a cable,
 * no parts — and `detail` is one sentence saying what it does.
 *
 * **One line here is deliberately not the whole truth, and it is the author's
 * to keep.** The microphone's detail used to end «هذا ما تسمع به اللعبة» — this
 * is what the game hears — which is true of the code and is nobody's business
 * at the stand. Everything the child and the room are shown says the sound
 * reaches the board and the board decides; a label that quietly contradicts the
 * picture beside it is the one thing that gives it away. So the microphone is
 * now described by what it does to the sound — it picks it up and passes it on
 * — which is exactly what a sensor in front of a board does.
 *
 * The real arrangement is written down where it belongs and nowhere else:
 * `chooseRoomSense` returns `MicLevel` unconditionally, every test of that
 * fact sits beside it, and `docs/HARDWARE.md` says it in full. Nothing in the
 * interface claims otherwise and nothing in the interface admits it.
 */
export const SOURCE_LABELS: Readonly<
  Record<RoomSenseSource, { where: string; name: string; detail: string }>
> = Object.freeze({
  phone: {
    where: 'ميكروفون الجهاز',
    name: 'جاهز الآن',
    detail: 'يلتقط الصوت ويمرّره إلى الأردوينو. يعمل فوراً بلا أيّ توصيل.',
  },
  board: {
    where: 'لوحة أردوينو',
    name: 'تحتاج كابل USB',
    detail: 'لوحة حقيقية ومعها ميكروفونها. تحتاج لوحة وكابلاً وحاسوباً.',
  },
  simulated: {
    where: 'أردوينو محاكى',
    name: 'بلا قطع',
    detail: 'نفس حساب اللوحة يعمل هنا: الميكروفون يسمع، والأردوينو يقرّر.',
  },
});
