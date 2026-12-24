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
 * **`device` is the default, and it is not the better experience.** The server's
 * ears are silent and let a child finish a sentence; the browser's chime before
 * every attempt and cut the sentence at the first pause, and neither can be
 * fixed from a web page. The default was `server` for exactly that reason.
 *
 * It was changed on request — «اجعلها الافتراضية» — and the reason it is a
 * reasonable default anyway is cost: every sentence the server hears is
 * charged, and a link handed to anyone who asks should not bill its owner by
 * the sentence. Where the browser's ears cannot work at all the game now moves
 * to the server's by itself, so the floor under this default is the better
 * engine rather than silence. See `createRecognizer`.
 */
export type HearingEngine = 'device' | 'server';

// Keeps the project's old name on purpose. The name changed; this string is
// a key in a child's browser, and renaming it would silently discard what
// they had already chosen.
const KEY = 'ar-voice-animals:asr';

/** The default, and what an unreadable or nonsense stored value falls back to. */
export const DEFAULT_ENGINE: HearingEngine = 'device';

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
 * The two engines in the order the switch shows them, the local one first.
 *
 * «اجعل الاول التعرف المحلي … والثاني اجعله التعرف السحابي». Kept beside the
 * labels and not in the page, so the order and the words are one decision.
 */
export const ENGINES: readonly HearingEngine[] = ['device', 'server'];

/**
 * The names shown to the adult, and what each one costs them.
 *
 * **The words are the owner's own, given sentence by sentence**, and only their
 * spelling was tidied: a local recogniser that is free and quick and chimes on
 * Android, and a cloud one that is silent, needs a subscription and answers a
 * second later. Those four facts are what decide between them, so they are what
 * the line says; anything longer had been read by nobody.
 *
 * **«المحلي» is the owner's word and not a technical claim.** Chrome records the
 * audio and has Google's service read it, so this engine needs a connection as
 * well. The switch said «على الجهاز» once, and then «تعرُّف المتصفّح» so as not
 * to promise otherwise. The name is theirs to choose; what stops it misleading
 * anybody is that the game says so itself when Google cannot be reached, and
 * moves to the cloud where it can. See `createRecognizer`.
 *
 * Split in two because the switch shows both halves at different weights:
 * `where` is the thing an adult is choosing between, `name` is the engine that
 * can be looked up, and `detail` is shown only for the side that is live.
 */
export const ENGINE_LABELS: Readonly<
  Record<HearingEngine, { where: string; name: string; detail: string }>
> = Object.freeze({
  device: {
    where: 'التعرّف المحلي',
    name: 'Web Speech API',
    detail:
      'خدمة للتعرّف على الكلام مبنيّة في كروم. مجّانية وسريعة، لكنّها تُصدر طنطنة عند بداية التعرّف ونهايته على أندرويد، وقد تقطع صوت اللاعب أحياناً.',
  },
  server: {
    where: 'التعرّف السحابي',
    name: 'ElevenLabs',
    detail:
      'خدمة سحابية احترافية للتعرّف على الكلام، لا تُصدر طنطنة في بداية التعرّف ولا في نهايته. تحتاج إلى إنترنت واشتراك شهري، ويحدث معها تأخير بسيط: نحو ثانية واحدة.',
  },
});
