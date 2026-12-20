/**
 * Which speech recogniser the game should use, as an adult's choice.
 *
 * **Why a setting and not just a fallback.** The two engines are not better and
 * worse, they are different trades, and which one wins depends on things the
 * code cannot see — whether there is signal in this room, how much of the
 * month's quota is left, whether the chime is bearable today:
 *
 *   - **On-device** (`Web Speech API`, served by Android's own recognition
 *     service): free, no key, no quota, works on a weak connection. Plays a
 *     listening tone on every session that no web page can mute, and ends an
 *     utterance at the first pause rather than at the end of a sentence.
 *   - **Server-side** (`ElevenLabs Scribe`): silent, lets a child finish a
 *     sentence, and reads Arabic far better. Costs a round trip of about a
 *     second, a key, and a few credits per answer.
 *
 * So the choice is offered, in the one place an adult is already looking — and
 * remembered, because it is a property of this phone in this house and not of
 * this session.
 *
 * `server` is the default. It is the better experience wherever it works, and
 * where it does not — no key, no network, a spent quota — the game falls back
 * on its own and the adult never has to know this setting exists.
 */
export type HearingEngine = 'device' | 'server';

// Keeps the project's old name on purpose. The name changed; this string is
// a key in a child's browser, and renaming it would silently discard what
// they had already chosen.
const KEY = 'ar-voice-animals:asr';

/** The default, and what an unreadable or nonsense stored value falls back to. */
export const DEFAULT_ENGINE: HearingEngine = 'server';

/**
 * Where the choice is kept.
 *
 * Injected so a test need not touch the real one, and read defensively: a
 * browser in private mode throws on `localStorage` rather than returning
 * nothing, and a settings read must never be able to stop the game starting.
 */
export interface PreferenceStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function store(): PreferenceStore | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

export function readHearingEngine(from: PreferenceStore | undefined = store()): HearingEngine {
  try {
    const stored = from?.getItem(KEY);
    return stored === 'device' || stored === 'server' ? stored : DEFAULT_ENGINE;
  } catch {
    return DEFAULT_ENGINE;
  }
}

export function writeHearingEngine(
  engine: HearingEngine,
  to: PreferenceStore | undefined = store(),
): void {
  try {
    to?.setItem(KEY, engine);
  } catch {
    // A full or refused storage is not worth a word to the adult: the choice
    // holds for this session either way, and the only loss is that it is not
    // remembered for the next one.
  }
}

/**
 * The names shown to the adult, which are the engineering ones.
 *
 * Asked for as «سمّه بشكل علمي». A setting that said «سريع» and «دقيق» would
 * be a guess dressed as a fact; these say what is actually running and where,
 * and anyone who wants to look either of them up can.
 *
 * The wording is plain on purpose — «التعرف الآلي على الكلام يحتاج ان يكون
 * الطف». The old lines were clipped to the point of being notes to a colleague
 * («بلا نغمة، ويُكمل الجملة. يحتاج مفتاحاً واتّصالاً، ونحو ثانية.»); these are
 * whole sentences, and the second says *the child* finishes their sentence,
 * which is the thing an adult actually cares about. The key is gone from the
 * list: an adult choosing between two engines cannot act on it, and the game
 * falls back by itself when there is none.
 *
 * Split in two because the switch shows both halves at different weights:
 * `where` is the thing an adult is choosing between, `name` is the engine that
 * can be looked up, and `detail` is shown only for the side that is live.
 */
export const ENGINE_LABELS: Readonly<
  Record<HearingEngine, { where: string; name: string; detail: string }>
> = Object.freeze({
  device: {
    where: 'على الجهاز',
    name: 'Web Speech API',
    detail: 'يعمل بلا إنترنت وبلا تكلفة، لكنّه يُصدر نغمة عند كل مرّة يستمع فيها.',
  },
  server: {
    where: 'على الخادم',
    name: 'ElevenLabs Scribe',
    detail: 'بلا نغمة، ويترك الطفل يُكمل جملته. يحتاج اتّصالاً ونحو ثانية.',
  },
});
