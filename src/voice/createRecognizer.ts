import type { Logger } from '@/core/Logger';
import { FallingBackRecognizer } from './FallingBackRecognizer';
import { ScribeRecognizer, type ScribeOptions } from './ScribeRecognizer';
import { WebSpeechRecognizer, type WebSpeechOptions } from './WebSpeechRecognizer';
import { SpeechErrorCode, type SpeechRecognizer } from './SpeechRecognizer';
import { readHearingEngine } from './hearingPreference';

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
 * The choice is made before each mode opens: first the adult's setting, then,
 * if it allows it, a question to the server about whether it holds a key.
 * **A deployment with no key behaves exactly as the game does today** — which
 * is the property that makes this safe to ship unfinished.
 */

/**
 * The last answer, so `createRecognizer` need not be async.
 *
 * **Not a cache of the question.** `chooseRecognition` really asks again on
 * every mode the child opens, which is what lets a choice made on the start
 * page take effect without a reload — and what lets a key that died between
 * two games be noticed before a child is waiting on it.
 *
 * Deliberately not a module-level promise: a test, and a page that reloads the
 * game without reloading the tab, both need to ask again.
 */
let decided: boolean | undefined;

/**
 * Whether the server could hear, asked even when nobody intends to use it.
 *
 * `undefined` until the question has been answered — which is not the same as
 * `false`, and the difference matters: a probe still in flight must not be read
 * as a deployment with no key.
 */
let serverHasKey: boolean | undefined;

export async function chooseRecognition(logger: Logger, endpoint?: string): Promise<boolean> {
  // **The adult's choice comes first, and short-circuits the probe.**
  //
  // Asking the server whether it holds a key is pointless when the answer
  // cannot change anything — and it is a request, over whatever connection
  // this phone has, before the first mode can start. See `hearingPreference`
  // for why the choice is offered at all.
  if (readHearingEngine() === 'device') {
    decided = false;
    logger.info('hearing through the browser, by choice', { chimes: true });
    // **Asked anyway, in the background, and not waited for.** The adult's
    // choice still decides which ears open — this does not second-guess it and
    // nothing here blocks the first mode. It exists so that *if* the browser's
    // ears turn out not to work on this phone at all, the game knows whether
    // there is anywhere else to hear from. Chrome's recognition is not on the
    // device: it ships the audio to Google. Where Google's speech service
    // cannot be reached the browser reports `network` and then transcribes
    // nothing for ever, and without this answer the only honest thing the game
    // could do was print a sentence and give up.
    void ScribeRecognizer.isConfigured(endpoint)
      .then((ready) => {
        serverHasKey = ready;
        if (ready) logger.info('a server fallback is available if the browser cannot hear');
      })
      .catch(() => {
        serverHasKey = false;
      });
    return decided;
  }
  decided = await ScribeRecognizer.isConfigured(endpoint);
  logger.info(decided ? 'hearing through the listening proxy' : 'hearing through the browser', {
    chimes: !decided,
  });
  return decided;
}

/** Forgets the decision, so the next `chooseRecognition` really asks. */
export function forgetRecognitionChoice(): void {
  decided = undefined;
  serverHasKey = undefined;
}

/** True once the server has said it holds a key, whoever is listening today. */
export function serverCanHear(): boolean {
  return serverHasKey === true;
}

/** True once the server has said it can transcribe. */
export function scribeIsReady(): boolean {
  return decided === true;
}

/** What Scribe needs of the mode's options: its languages, and nothing about tones. */
function scribeOptions(options: WebSpeechOptions): ScribeOptions {
  return {
    ...(options.locale ? { locale: options.locale } : {}),
    ...(options.fallbackLocale ? { secondLocale: options.fallbackLocale } : {}),
  };
}

/**
 * Builds the recogniser for one mode.
 *
 * The options are the Web Speech ones because every one of them exists to
 * manage the chiming — a silence budget, a restart policy, interim results.
 * Scribe has nothing to manage, so it ignores all but the languages. Keeping one
 * signature means the game asks for *hearing* and does not care which.
 */
export function createRecognizer(logger: Logger, options: WebSpeechOptions = {}): SpeechRecognizer {
  if (!scribeIsReady()) {
    const browser = new WebSpeechRecognizer(logger, options);
    // **Bare when there is nowhere to fall back to**, which keeps a deployment
    // with no key behaving exactly as it does today — the property that made
    // this whole choice safe to ship.
    if (!serverCanHear()) return browser;

    // And wrapped when there is. The browser's ears need no key and no quota,
    // so the one thing that can stop them dead is being unable to reach the
    // service that does the actual recognising. That is not the child's doing,
    // it is not the adult's setting being wrong, and asking again will never
    // fix it — so the game hears the other way instead of printing a sentence
    // about the internet at somebody whose internet is fine.
    return new FallingBackRecognizer(
      logger,
      browser,
      () => new ScribeRecognizer(logger, scribeOptions(options)),
      [SpeechErrorCode.Network],
    );
  }

  // Wrapped, not bare. The startup check catches a key that is already dead;
  // this catches one that dies while a child is in the middle of playing —
  // a revoked key or a spent month — by hearing the other way instead of
  // hearing nothing, which is strictly worse than the tone it replaced.
  return new FallingBackRecognizer(
    logger,
    new ScribeRecognizer(logger, scribeOptions(options)),
    () => new WebSpeechRecognizer(logger, options),
  );
}
