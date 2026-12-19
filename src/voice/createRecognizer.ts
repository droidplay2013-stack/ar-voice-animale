import type { Logger } from '@/core/Logger';
import { FallingBackRecognizer } from './FallingBackRecognizer';
import { ScribeRecognizer } from './ScribeRecognizer';
import { WebSpeechRecognizer, type WebSpeechOptions } from './WebSpeechRecognizer';
import type { SpeechRecognizer } from './SpeechRecognizer';

/**
 * Which way the game hears: the phone's own recogniser, or one of its own.
 *
 * Both exist for a reason and neither is a fallback for the other's bugs:
 *
 *   - `WebSpeechRecognizer` needs nothing — no key, no network beyond Google's,
 *     no cost — and answers quickly. It also chimes on every start and cuts a
 *     sentence at the first pause, and neither can be fixed from a web page.
 *   - `ScribeRecognizer` never chimes and lets a child finish a sentence, and
 *     costs a round trip, a key and a fraction of a cent an hour.
 *
 * The choice is made once, at startup, by asking the server whether it holds a
 * key. **A deployment with no key behaves exactly as the game does today** —
 * which is the property that makes this safe to ship unfinished.
 */

/**
 * Asked once, before anything listens. Cached, because every mode asks.
 *
 * Deliberately not a module-level promise: a test, and a page that reloads the
 * game without reloading the tab, both need to ask again.
 */
let decided: boolean | undefined;

export async function chooseRecognition(logger: Logger, endpoint?: string): Promise<boolean> {
  decided = await ScribeRecognizer.isConfigured(endpoint);
  logger.info(decided ? 'hearing through the listening proxy' : 'hearing through the browser', {
    chimes: !decided,
  });
  return decided;
}

/** Forgets the decision, so the next `chooseRecognition` really asks. */
export function forgetRecognitionChoice(): void {
  decided = undefined;
}

/** True once the server has said it can transcribe. */
export function scribeIsReady(): boolean {
  return decided === true;
}

/**
 * Builds the recogniser for one mode.
 *
 * The options are the Web Speech ones because every one of them exists to
 * manage the chiming — a silence budget, a restart policy, interim results.
 * Scribe has nothing to manage, so it ignores all but the locale. Keeping one
 * signature means the game asks for *hearing* and does not care which.
 */
export function createRecognizer(logger: Logger, options: WebSpeechOptions = {}): SpeechRecognizer {
  if (!scribeIsReady()) return new WebSpeechRecognizer(logger, options);

  // Wrapped, not bare. The startup check catches a key that is already dead;
  // this catches one that dies while a child is in the middle of playing —
  // a revoked key or a spent month — by hearing the other way instead of
  // hearing nothing, which is strictly worse than the tone it replaced.
  return new FallingBackRecognizer(
    logger,
    new ScribeRecognizer(logger, options.locale ? { locale: options.locale } : {}),
    () => new WebSpeechRecognizer(logger, options),
  );
}
