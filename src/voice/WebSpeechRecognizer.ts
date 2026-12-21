import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import {
  SpeechErrorCode,
  type SpeechError,
  type SpeechRecognizer,
  type SpeechResult,
} from './SpeechRecognizer';

/**
 * The browser's own speech recognition, behind the game's contract.
 *
 * Chrome on Android is the target and the only engine that matters here: it
 * recognises Arabic well, it is free, and it needs no key and no asset. It also
 * sends the audio to Google's servers, which is worth knowing and is why
 * nothing outside this file is allowed to hold a microphone.
 *
 * **One session per question.** `continuous` is on, and the restart below is
 * only for a session the browser ends on its own. Android plays its listening
 * earcon on every `start()`, so a session per utterance chimed like a
 * notification several times a question — over the guide's voice, while the
 * child was still deciding what to say. Any restart that does happen is
 * invisible upstream: `isListening` stays true across it.
 */

/** The shape of the browser object, which TypeScript's DOM lib does not carry. */
interface BrowserRecognition {
  lang: string;
  continuous: boolean;
  /**
   * Chrome's on-device mode. Recognition runs in the phone instead of going to
   * Google's servers — which is the only way the listening tone can actually
   * stop, since the tone belongs to the Android recognition service.
   */
  processLocally?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: BrowserRecognitionEvent) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

interface BrowserRecognitionEvent {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: {
      readonly isFinal: boolean;
      readonly length: number;
      [alternative: number]: { readonly transcript: string; readonly confidence: number };
    };
  };
}

/** How many readings of one utterance to ask the engine for. */
const MAX_ALTERNATIVES = 5;

/**
 * The statics that offer on-device recognition, where the browser has them.
 *
 * `available` answers for a set of languages: «available» means the language
 * pack is already on the phone, «downloadable» means `install` can fetch it.
 * Both are recent and **their support on Android is disputed** — the
 * documentation says desktop, one compatibility table says Chrome 139 on
 * Android as an experiment, and a developer report has the first call on
 * Android answering «unavailable». So this is written as a hope, not a plan:
 * asked for at startup, used if it arrives, and never waited on.
 */
interface OnDeviceRecognition {
  available?: (query: {
    langs: readonly string[];
    processLocally: boolean;
  }) => Promise<string>;
  install?: (query: { langs: readonly string[] }) => Promise<boolean>;
}

interface RecognitionWindow {
  SpeechRecognition?: (new () => BrowserRecognition) & OnDeviceRecognition;
  webkitSpeechRecognition?: new () => BrowserRecognition;
}

export interface WebSpeechOptions {
  readonly locale?: string;
  readonly interimResults?: boolean;
  readonly autoRestart?: boolean;
  /**
   * How many silent rounds before the microphone is let go.
   *
   * Each one costs a listening tone on Android, so this is how many a child
   * hears for saying nothing. A caller with a question on the screen should
   * raise it: see the note on `EMPTY_ROUNDS_BEFORE_GIVING_UP`.
   */
  readonly silenceBudget?: number;
  /**
   * The language to fall back to when the device has no pack for `locale`.
   *
   * **A mode that cannot be answered aloud is worse than one answered in the
   * wrong language.** The English quiz asks for `en-US`, and a phone set up in
   * Arabic often has no pack for it: Android answers `language-not-supported`,
   * the session dies, and the chip vanishes the instant it is pressed — «اضغط
   * لاتكلم فتختفي دون ان تميز كلامي او تكتبه».
   *
   * The English letters already carry the Arabic spelling of every name they
   * are asked by — «بي», «سي», «جاي» — written for exactly this case, with a
   * note that «a phone whose recogniser falls back to the system language still
   * produces them». Nothing used it, because nothing ever fell back. This is
   * that fallback: one retry, in the language the phone actually has, where the
   * alternative is a mode with no voice in it at all.
   */
  readonly fallbackLocale?: string;
}

/**
 * How long to wait before restarting.
 *
 * Not zero. A restart in the same tick as the end is refused by Chrome often
 * enough to matter, and an engine that ends immediately — no microphone, a
 * revoked permission — would spin at the frame rate.
 *
 * As short as that allows, though: a child who speaks during the gap is simply
 * not heard, and they do not know there is a gap.
 */
const RESTART_DELAY_MS = 120;

/**
 * How long to wait for the other user of the microphone to let go, in ms.
 *
 * **The missing half of a handover that only ever worked one way.** `MicLevel`
 * waits exactly this long before asking for the device, because the
 * recogniser's `abort()` returns long before Android has actually freed it.
 * The reverse was never true: the quiz releases the effects' microphone and
 * starts recognition in the *same tick*, on the same phase change — and
 * `track.stop()` returns just as early as `abort()` does.
 *
 * So on a phone the engine opened its session on a device that was still held,
 * got silence for the whole utterance, and ended with `no-speech` — which is
 * swallowed as ordinary, and which Android answers with a tone. A chime on
 * every attempt and not one word recognised, while the clap and the whistle
 * worked perfectly, because those are what had the microphone.
 *
 * Only the first session pays it. Restarts inside a listening run are not
 * taking the device from anyone.
 */
const HANDOVER_MS = 250;

/**
 * How long to wait before reopening after an utterance the app will answer.
 *
 * **Two of the four tones a turn used to cost were spent on nothing.** Chrome
 * ends the session once it settles an utterance, which is one tone; the restart
 * 120 ms later is a second; and the guide, answering what was just heard, quiets
 * the ears a moment after that, which aborts the session it just opened for a
 * third. The child hears a burst over their own last word and none of it means
 * anything.
 *
 * So a settled utterance with words in it buys a pause instead of a restart.
 * The guide's answer lands inside it and disarms the timer, and the only tone
 * left in the turn is the one after the line ends, where it reads as «your
 * turn». Long enough for a recorded clip to be asked for, short enough that a
 * child who speaks again hears the game come back.
 *
 * Nothing is lost if the app does not answer: the pause ends and the ears open.
 */
const ANSWER_DELAY_MS = 600;

/**
 * How much longer to wait after each silent round, and the ceiling.
 *
 * **The tone is charged per `start()`, so the only lever a page has is how
 * often it restarts.** Chrome ends a session after a stretch of silence
 * whatever `continuous` says, and the timeout is not configurable; restarting
 * on a fixed short delay therefore turns a standing question into a burst —
 * ten rounds of a quiet child arriving as ten tones in a few seconds, which is
 * what «يطنطن بشكل متتالي» describes.
 *
 * Backing off is the one fix the field has: it does not remove a tone, it
 * spreads them. A child who speaks in the first few seconds is answered as
 * fast as before, because the first restart is unchanged and a heard utterance
 * resets the count; a child who has wandered off costs a tone every few
 * seconds instead of every few hundred milliseconds. The same shape as the fix
 * in elie222/rakazo#1362, which delays the restart after repeated speech-free
 * sessions.
 *
 * The ears still close in the end — see `silenceBudget` — and the chip then
 * invites a tap, which is what the research on voice interfaces for children
 * recommends over listening for ever: one clearly visible listening state that
 * the child re-arms, rather than a microphone that is always nearly open.
 */
const EMPTY_BACKOFF = 3;
const MAX_EMPTY_DELAY_MS = 3000;

/**
 * How many empty rounds before it stops trying.
 *
 * **This number is how many tones a child hears for saying nothing**, and that
 * is the only consideration. Android plays one on every session, the page
 * cannot mute it, and a quiet room ends every session with `no-speech` — so an
 * ear that keeps reopening chimes at a child who has walked away, for as long
 * as the mode is open. It was twenty, which is a minute and a half of chiming
 * into an empty room, and it was the reported fault.
 *
 * Three is roughly ten seconds of listening: long enough for a child to gather
 * themselves after being asked something, short enough that the chiming stops
 * before it becomes the loudest thing in the room. After that the ears sleep
 * and the chip invites a tap, and the three ways back — the guide speaking
 * again, the next question, a tap — are all moments where a tone *means*
 * something, because the child just did or heard something.
 *
 * **But it is the default, not the rule, and the caller overrides it.** Three
 * is right where nothing is being asked — the dog, once its lesson is over,
 * waiting for a child who may have wandered off. It is wrong where a question
 * is standing on the screen: there somebody *is* being asked to speak, they
 * are entitled to think about it, and ears that close mid-question are the
 * mode not working. Cutting this to three broke exactly that, on the laptop as
 * well as the phone, and no test of either half saw it — see
 * `src/quiz/answeringAloud.test.ts`.
 */
const EMPTY_ROUNDS_BEFORE_GIVING_UP = 3;

/**
 * The longest the caller's «the phone is talking» may be believed, in ms.
 *
 * **Deafness has no way back on this engine, so the flag that causes it expires.**
 * `setQuiet(true)` shuts the microphone for the guide's line and only
 * `setQuiet(false)` opens it again — there is no tick, no retry and no press
 * that can get past it, because every one of them is deliberately held back to
 * save a tone. One missing `setQuiet(false)` therefore means a game that never
 * hears another word, which is both the worst failure this file has and the
 * hardest to see: nothing errors, the chip reads «اضغط وتكلّم», and the child
 * presses it for ever.
 *
 * The cause found was a guide line cut short, whose ending was never announced
 * — fixed where it belongs, in `SpeechVoice`. This is the net under it, and it
 * is cheap: when the pairing is honest the flag is cleared long before this,
 * and the timer never fires.
 *
 * Far longer than any line the guide has: the recordings run a few seconds and
 * the silent fallback is capped by the length of the text. Short enough that a
 * child who presses the chip again gets a working microphone rather than a game
 * to restart.
 */
const QUIET_EXPIRY_MS = 25_000;

export class WebSpeechRecognizer implements SpeechRecognizer {
  /** Not `readonly`: it changes once, if the device has no pack for it. */
  locale: string;
  /** Spent on the first `language-not-supported`, so this is tried once. */
  private fallbackLocale: string | undefined;

  private readonly logger: Logger;
  private readonly autoRestart: boolean;
  private readonly silenceBudget: number;
  private readonly engine: BrowserRecognition | undefined;

  private readonly resultHandlers = new Set<(result: SpeechResult) => void>();
  private readonly errorHandlers = new Set<(error: SpeechError) => void>();
  private readonly stateHandlers = new Set<(listening: boolean) => void>();
  private readonly roundHandlers = new Set<(code: string) => void>();

  /** What the caller asked for, which is not the same as what the engine is doing. */
  private wanted = false;
  private running = false;
  private emptyRounds = 0;
  /** An utterance was settled and the app is probably about to answer it. */
  private justHeard = false;
  private restartTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  /** True while the phone is talking: no new session, and so no tone. */
  private quiet = false;
  /** Lets go of `quiet` if nobody ever does. See `QUIET_EXPIRY_MS`. */
  private quietTimer: ReturnType<typeof setTimeout> | undefined;
  /** Spent the first time a local session fails, so the cloud is tried once. */
  private mayLeaveTheDevice = true;
  /**
   * Whether the next session should run on the device.
   *
   * Held here rather than written straight onto the engine, because the pack it
   * waits for is hundreds of megabytes: the `await` can land in the middle of a
   * live session, and changing what an engine is while it runs is undefined.
   * Applied where a session actually opens.
   */
  private localSpeechWanted = false;
  private restartWanted = false;

  constructor(logger: Logger, options: WebSpeechOptions = {}) {
    this.logger = logger.child('WebSpeech');
    this.locale = options.locale ?? 'ar-SA';
    this.fallbackLocale =
      options.fallbackLocale && options.fallbackLocale !== this.locale
        ? options.fallbackLocale
        : undefined;
    this.autoRestart = options.autoRestart ?? true;
    this.silenceBudget = Math.max(1, options.silenceBudget ?? EMPTY_ROUNDS_BEFORE_GIVING_UP);

    const api = globalThis as unknown as RecognitionWindow;
    const Recognition = api.SpeechRecognition ?? api.webkitSpeechRecognition;
    if (!Recognition) {
      this.engine = undefined;
      this.logger.info('no speech recognition on this browser');
      return;
    }

    const engine = new Recognition();
    engine.lang = this.locale;
    // **Continuous, because Android beeps on every start.**
    //
    // This was false, on the reasoning that Android treats a continuous
    // session as a long dictation and grows less willing to return anything,
    // so a short utterance followed by a fresh start is both more accurate
    // and how the engine is meant to be used.
    //
    // All true, and it loses to something it did not account for: the system
    // plays its listening earcon on every `start()`. With one start per
    // utterance the phone chimed like a notification several times a question
    // — over the guide's own voice, while the child was still working out
    // what to say. A tone the child cannot explain, arriving while they are
    // trying to speak, costs far more than any accuracy it buys back.
    //
    // One start per question now, so one tone, at the moment it means
    // something: the game is listening.
    engine.continuous = true;
    engine.interimResults = options.interimResults ?? true;
    // Several readings of each utterance, not one. The matcher downstream is
    // choosing between four letters or a short list of commands, so it *can*
    // judge the alternatives — and the right answer is often the second,
    // beaten by an ordinary word that answers nothing.
    engine.maxAlternatives = MAX_ALTERNATIVES;

    this.engine = engine;
    this.askForOnDeviceSpeech(api.SpeechRecognition);

    engine.onstart = () => {
      this.running = true;
    };
    engine.onresult = (event) => this.handleResult(event);
    engine.onerror = (event) => this.handleError(event.error, event.message);
    engine.onend = () => this.handleEnd();
  }

  /**
   * Ask for recognition that runs in the phone, and take it if it comes.
   *
   * **This is the only thing that can remove the listening tone.** The tone is
   * played by Android's recognition service, not by Chrome and not by this
   * game, and no property of the Web Speech API mutes it — every other fix in
   * this file reduces how *often* it sounds. On-device recognition never calls
   * that service, so there is nothing to chime.
   *
   * Written to cost nothing when it is not there, because on Android it very
   * likely is not: no `await` on the hot path, failures swallowed, and the
   * cloud path untouched. If the flag does land, the engine picks it up on its
   * next start; sessions already running are left alone.
   *
   * It is also the stronger privacy answer. The cloud path sends a child's
   * voice to Google to be transcribed; on-device recognition does not leave
   * the phone at all.
   */
  private askForOnDeviceSpeech(statics: OnDeviceRecognition | undefined): void {
    const engine = this.engine;
    if (!engine || !statics?.available) return;

    const query = { langs: [this.locale], processLocally: true };
    void Promise.resolve(statics.available(query))
      .then(async (state) => {
        if (state === 'downloadable' && statics.install) {
          // A pack is hundreds of megabytes: asked for, never waited on, and
          // the cloud path keeps working for every session until it arrives.
          this.logger.info('asking for an on-device voice pack', { locale: this.locale });
          // **What it answered, not that it answered.** This threw the result
          // away and called the pack installed either way, so a refused or
          // unfinished download still switched the engine to local processing —
          // and a local engine with no pack hears nothing at all.
          const installed = await statics.install({ langs: [this.locale] });
          if (!installed) {
            this.logger.info('the voice pack did not install; staying in the cloud');
            return;
          }
          state = 'available';
        }
        if (state !== 'available') {
          this.logger.info('speech stays in the cloud, with its tone', { state });
          return;
        }
        this.localSpeechWanted = true;
        this.logger.info('speech runs on the phone; no listening tone', {
          locale: this.locale,
        });
      })
      .catch((error: unknown) => {
        // A refusing browser, a policy, an unsupported language: all the same
        // answer, which is the one the game already works under.
        this.logger.info('on-device speech unavailable', { error: String(error) });
      });
  }

  get isSupported(): boolean {
    return this.engine !== undefined;
  }

  /**
   * It chimes, and that is the fact the whole rationing above is built on.
   *
   * Android plays its listening tone on every session this opens. Nothing in
   * this class can stop it — see the note on `emptyRounds`.
   */
  readonly chimes = true;

  /**
   * Whether the game should consider the microphone open.
   *
   * Deliberately what was *asked for* rather than whether the engine happens to
   * be mid-utterance. The restart between utterances is an implementation
   * detail, and a listening indicator that blinked through every one of them
   * would tell the child to stop talking several times a sentence.
   */
  get isListening(): boolean {
    return this.wanted;
  }

  start(): void {
    if (this.disposed || !this.engine || this.wanted) return;
    this.wanted = true;
    this.emptyRounds = 0;
    // Announced immediately, so the chip says "listening" for the quarter
    // second below rather than lagging a beat behind the question.
    this.announceState();
    this.scheduleRestart(HANDOVER_MS);
  }

  /**
   * Asks it not to begin a new session for a moment, without giving up the
   * microphone.
   *
   * For the window where the phone itself is talking. Stopping outright would
   * hand the device back and cost two tones to get it again; this simply
   * defers the restart, and takes it the instant the room is quiet.
   */
  setQuiet(quiet: boolean): void {
    if (this.quiet === quiet) return;
    this.quiet = quiet;

    if (this.quietTimer) {
      clearTimeout(this.quietTimer);
      this.quietTimer = undefined;
    }
    if (quiet) {
      this.quietTimer = setTimeout(() => {
        this.quietTimer = undefined;
        if (!this.quiet) return;
        // Said loudly, because it means a line somewhere never announced its
        // end and the only visible symptom is a game that stopped hearing.
        this.logger.warn('nobody said the guide had finished; opening the ears anyway');
        this.setQuiet(false);
      }, QUIET_EXPIRY_MS);
    }

    // **A restart already armed must be disarmed, not just un-wanted.**
    //
    // The ordinary order of events is the engine ending a moment *before* the
    // guide starts speaking — a silence ends the session, and the guide is
    // usually speaking because of that silence. So by the time this is called
    // there is already a timer counting down, and leaving it to fire lands the
    // tone squarely on the line. That is the beeping heard over فوفو: not a
    // session begun during the speech, but one begun just before it and timed
    // to arrive in the middle.
    if (quiet) {
      if (this.restartTimer) {
        this.clearRestart();
        this.restartWanted = true;
      }

      // **And the session already running is ended, not left to end itself.**
      //
      // Left alone it hears the line, understands none of it — what the
      // microphone picks up while the phone is talking is the phone, and the
      // callers all discard it — and then ends on its own with `no-speech`
      // somewhere in the middle of the sentence, which Android answers with
      // the error tone. Nothing is lost by ending it early, because nothing
      // was being kept.
      //
      // It costs one tone to open again when the line finishes, and that tone
      // was going to be spent anyway: the session would have ended during the
      // line and been restarted after it. The difference is only where it
      // lands, and after the guide's voice it reads as "your turn".
      if (this.running) {
        this.restartWanted = true;
        try {
          this.engine?.abort();
        } catch (error) {
          this.logger.debug('could not end the session for the guide', error);
        }
      }
      return;
    }

    if (this.restartWanted && this.wanted) {
      this.restartWanted = false;
      this.scheduleRestart();
    }
  }

  stop(): void {
    if (!this.wanted) return;
    this.wanted = false;
    this.clearRestart();
    this.announceState();
    // `abort` rather than `stop`: stop asks for a final result from whatever it
    // has, which arrives after the game has moved on and answers the question
    // that is no longer being asked.
    try {
      this.engine?.abort();
    } catch (error) {
      this.logger.warn('could not abort recognition', error);
    }
  }

  onResult(handler: (result: SpeechResult) => void): Disposable {
    this.resultHandlers.add(handler);
    return { dispose: () => this.resultHandlers.delete(handler) };
  }

  onError(handler: (error: SpeechError) => void): Disposable {
    this.errorHandlers.add(handler);
    return { dispose: () => this.errorHandlers.delete(handler) };
  }

  onStateChange(handler: (listening: boolean) => void): Disposable {
    this.stateHandlers.add(handler);
    return { dispose: () => this.stateHandlers.delete(handler) };
  }

  /**
   * How each recognition session ended, including the ordinary ways.
   *
   * For diagnostics only — nothing the child sees may hang off this, because a
   * quiet room fires it constantly and that is not a fault.
   */
  /**
   * The app has judged the last utterance to be a sentence in progress.
   *
   * Chrome settles on a pause, not on a sentence, so «ارسم لي… نجمة» arrives as
   * two finals. Only the caller can tell the difference between a request that
   * failed and half of one, and the difference matters here: a settled
   * utterance normally buys `ANSWER_DELAY_MS` of quiet, on the reasoning that
   * the app is about to answer it. Nothing is about to answer half a sentence,
   * and the child is still saying the rest of it, so the ears go back as fast
   * as they would after any ordinary silence.
   */
  stillSpeaking(): void {
    this.justHeard = false;
  }

  onRound(handler: (code: string) => void): Disposable {
    this.roundHandlers.add(handler);
    return { dispose: () => this.roundHandlers.delete(handler) };
  }

  dispose(): void {
    this.disposed = true;
    if (this.quietTimer) {
      clearTimeout(this.quietTimer);
      this.quietTimer = undefined;
    }
    this.stop();
    this.resultHandlers.clear();
    this.errorHandlers.clear();
    this.stateHandlers.clear();
    this.roundHandlers.clear();
    if (this.engine) {
      this.engine.onresult = null;
      this.engine.onerror = null;
      this.engine.onend = null;
      this.engine.onstart = null;
    }
  }

  private begin(): void {
    if (!this.engine || !this.wanted || this.running) return;
    // Checked here as well as at every call site, because this is the one
    // place a session can actually open and the call sites are a quarter
    // second of waiting away from it — long enough for the guide to have
    // started talking since. Deferred rather than dropped: `setQuiet(false)`
    // takes it the moment the line ends.
    if (this.quiet) {
      this.restartWanted = true;
      return;
    }
    // The turn is over: whatever was said has been answered or dropped, and
    // the next session is a fresh one.
    this.justHeard = false;
    // Applied here and nowhere else — see `localSpeechWanted`. A session that
    // is already open keeps whatever it opened with.
    this.engine.processLocally = this.localSpeechWanted;
    try {
      this.engine.start();
    } catch (error) {
      // `InvalidStateError` means it is already running, which is harmless and
      // happens whenever a restart races the engine's own end.
      this.logger.debug('recognition would not start', error);
      this.scheduleRestart();
    }
  }

  private handleResult(event: BrowserRecognitionEvent): void {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const best = result?.[0];
      if (!best) continue;
      // **An utterance with no words in it is not something the child said.**
      //
      // Chrome settles a final result with an empty transcript — a cough, a
      // door, the tail of the phone's own voice — and every listener
      // downstream reads a result it cannot place as a request it cannot
      // grant: the quiz says «لم أسمعك جيداً» and the genie says, out loud,
      // that it does not know how to draw this. Announcing a failure to
      // understand silence is worse than saying nothing, because it arrives
      // while the child is still deciding what to say and reads as a refusal
      // of whatever they were about to ask for.
      //
      // Guarded here rather than at each of the three call sites: it is one
      // fact about the engine, and the site that forgets it is the one that
      // ships the apology.
      if (!best.transcript.trim()) continue;
      this.emptyRounds = 0;
      if (result?.isFinal) this.justHeard = true;

      const alternatives: string[] = [];
      for (let k = 0; k < (result?.length ?? 0); k++) {
        const said = result?.[k]?.transcript;
        if (said && said.trim()) alternatives.push(said);
      }

      for (const handler of this.resultHandlers) {
        handler({
          transcript: best.transcript,
          alternatives,
          // Chrome reports 0 for interim results and sometimes for final ones
          // too. Treated as "unknown" rather than "bad", because refusing a
          // perfectly clear word over a missing number is worse than taking it.
          confidence: best.confidence,
          isFinal: result?.isFinal ?? false,
        });
      }
    }
  }

  private handleError(code: string, message?: string): void {
    // Ordinary, and not worth telling the *child* about: a quiet room ends
    // every utterance this way, and `aborted` is what `stop()` itself causes.
    //
    // Reported to the diagnostics all the same. Swallowing these silently is
    // why a microphone that was never actually being handed over looked, from
    // five rounds of testing on a real phone, exactly like a child who was not
    // speaking loudly enough: the one code that would have said otherwise was
    // the one code nothing ever showed.
    if (code === 'no-speech' || code === 'aborted') {
      // Only a genuinely empty round counts against the budget. `aborted` is
      // this class's own doing — `stop()`, and the guide taking the floor — and
      // counting it would spend the budget on the guide's lines and leave the
      // dog deaf after three of them.
      if (code === 'no-speech') this.emptyRounds += 1;
      for (const handler of this.roundHandlers) handler(code);
      return;
    }

    const mapped =
      code === 'not-allowed' || code === 'service-not-allowed'
        ? SpeechErrorCode.PermissionDenied
        : code === 'network'
          ? SpeechErrorCode.Network
          : // **A missing language pack is a capability, not a crash.** Android's
            // recognition service answers `language-not-supported` when it has
            // nothing for the language asked of it, which on a phone set up in
            // Arabic is what every `en-US` session gets. Left in the unknown
            // bucket it reached the screen as «تعذّر السمع:
            // language-not-supported» — a red line, in Arabic, about a code, in
            // front of a child, for a device doing nothing wrong. Reported as
            // «في احزر بالانجليزية يكتب تعذر السمع».
            //
            // Named for what it is instead, so the mode does what it already
            // does for a refused microphone: drops the chip and lets the four
            // buttons carry the lesson.
            code === 'language-not-supported'
            ? SpeechErrorCode.NotSupported
            : SpeechErrorCode.Unknown;

    // **A local engine that cannot hear is worse than no local engine.**
    //
    // `processLocally` is the one thing that removes the listening tone, so it
    // is taken whenever the browser offers it — and desktop Chrome offers it
    // for `en-US` and almost nothing else, which is why this failed in the
    // English lesson and only there. If the pack is not really usable the
    // session dies the instant it opens, which from the outside is a chip that
    // vanishes the moment it is pressed with nothing written down.
    //
    // Nobody is told. The cloud path is what the game ran on for its whole life
    // and it works; the only cost is the tone, and a tone beats silence.
    if (this.localSpeechWanted && this.mayLeaveTheDevice) {
      this.logger.warn('on-device speech failed; going back to the cloud', { code });
      this.mayLeaveTheDevice = false;
      this.localSpeechWanted = false;
      this.scheduleRestart();
      return;
    }

    // **One retry in a language the phone has, before giving the mode up.**
    // See `fallbackLocale`. Not an error anybody is told about: nothing has
    // failed from the child's side, and the names they will say are spelled in
    // the fallback language already.
    if (mapped === SpeechErrorCode.NotSupported && this.fallbackLocale && this.engine) {
      this.logger.info('no pack for this language; asking in the phone\u2019s own', {
        from: this.locale,
        to: this.fallbackLocale,
      });
      this.locale = this.fallbackLocale;
      this.fallbackLocale = undefined;
      this.engine.lang = this.locale;
      // Still wanted, so the press that opened this session still stands: the
      // child pressed once and is owed one listening round for it.
      this.scheduleRestart();
      return;
    }

    // Neither will come right by asking again: a refused microphone is refused
    // a second time, and a language pack the phone does not have will not
    // appear between two sessions. Retrying either only chimes.
    if (mapped === SpeechErrorCode.PermissionDenied || mapped === SpeechErrorCode.NotSupported) {
      this.wanted = false;
      this.announceState();
    }

    this.logger.warn(`recognition error: ${code}`);
    const error: SpeechError = { code: mapped, message: message ?? code };
    for (const handler of this.errorHandlers) handler(error);
  }

  private handleEnd(): void {
    this.running = false;
    if (!this.wanted || !this.autoRestart || this.disposed) return;
    // Held back while the caller says the room is busy. Every restart costs
    // the system's listening tone, and a tone over the guide's own line is a
    // notification the child cannot explain arriving at the worst moment.
    if (this.quiet) {
      this.restartWanted = true;
      return;
    }

    if (this.emptyRounds >= this.silenceBudget) {
      this.logger.info('nothing heard for many rounds; letting the microphone go');
      this.wanted = false;
      this.announceState();
      return;
    }
    // A turn the app is about to answer: see `ANSWER_DELAY_MS`.
    this.scheduleRestart(this.justHeard ? ANSWER_DELAY_MS : this.emptyDelay());
  }

  /**
   * The wait before reopening after a round that heard nothing.
   *
   * Unchanged for the first one, so a child who simply paused is not made to
   * wait: the cost of a burst is paid by the rounds nobody is speaking in.
   */
  private emptyDelay(): number {
    if (this.emptyRounds <= 1) return RESTART_DELAY_MS;
    return Math.min(RESTART_DELAY_MS * EMPTY_BACKOFF ** (this.emptyRounds - 1), MAX_EMPTY_DELAY_MS);
  }

  private scheduleRestart(delay = RESTART_DELAY_MS): void {
    if (this.restartTimer || !this.wanted) return;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = undefined;
      this.begin();
    }, delay);
  }

  private clearRestart(): void {
    if (!this.restartTimer) return;
    clearTimeout(this.restartTimer);
    this.restartTimer = undefined;
  }

  private announceState(): void {
    for (const handler of this.stateHandlers) handler(this.wanted);
  }
}
