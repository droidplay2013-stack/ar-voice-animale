import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import {
  SpeechErrorCode,
  type SpeechError,
  type SpeechRecognizer,
  type SpeechResult,
} from './SpeechRecognizer';

/**
 * Hears one way, and switches to the other rather than going deaf.
 *
 * **The failure this exists to prevent.** A key revoked, or a month's quota
 * spent, leaves a game that records every answer a child gives and has all of
 * them refused — hearing nothing at all, which is strictly worse than the
 * chiming it replaced. The startup check catches a key that is already dead;
 * this catches one that dies at the worst possible moment, which is while a
 * child is in the middle of playing.
 *
 * It swaps once and only downwards. The browser's own recogniser needs no key
 * and no quota, so there is nothing to swap back to and nothing to retry: a
 * second attempt on a dead key is another refused answer, and the child is
 * still waiting.
 *
 * Handlers are held here rather than on the recogniser underneath, so a caller
 * that subscribed once keeps hearing through the swap without knowing it
 * happened. That is the whole interface: the game asks for hearing and does not
 * care which kind it got.
 */
export class FallingBackRecognizer implements SpeechRecognizer {
  private active: SpeechRecognizer;
  private readonly makeFallback: () => SpeechRecognizer;
  private readonly logger: Logger;

  private readonly resultHandlers = new Set<(result: SpeechResult) => void>();
  private readonly errorHandlers = new Set<(error: SpeechError) => void>();
  private readonly stateHandlers = new Set<(listening: boolean) => void>();
  private readonly roundHandlers = new Set<(code: string) => void>();
  private bridges: Disposable[] = [];

  private swapped = false;
  private wanted = false;
  private quiet = false;

  /**
   * Which failures are worth swapping over, rather than reporting.
   *
   * It used to be one hard-coded code, because the swap only ever ran one way:
   * a dead key on the server's ears, falling back to the browser's. The reverse
   * direction has a different trigger and the same shape. Chrome does not hear
   * on the device — it sends the audio to Google and reads the words back — so
   * a phone that cannot reach Google's speech service reports `network` and
   * then transcribes nothing, for ever, on a connection that is otherwise fine.
   * Reported by somebody testing the deployed game: «عند وضع المايك على web
   * speech تظهر له رسالة خطأ لا يصل الإنترنت مع أنه شابك إنترنت».
   */
  private readonly swapOn: ReadonlySet<string>;

  constructor(
    logger: Logger,
    first: SpeechRecognizer,
    makeFallback: () => SpeechRecognizer,
    swapOn: readonly string[] = [SpeechErrorCode.NotSupported],
  ) {
    this.logger = logger;
    this.active = first;
    this.makeFallback = makeFallback;
    this.swapOn = new Set(swapOn);
    this.listenTo(first);
  }

  get isSupported(): boolean {
    return this.active.isSupported;
  }

  get isListening(): boolean {
    return this.active.isListening;
  }

  /** The ears in use right now, not the ones this was built with. */
  get chimes(): boolean {
    return this.active.chimes ?? true;
  }

  get locale(): string {
    return this.active.locale;
  }

  /** Which way it is hearing, for the developer panel and for tests. */
  get usingFallback(): boolean {
    return this.swapped;
  }

  start(): void {
    this.wanted = true;
    this.active.start();
  }

  stop(): void {
    this.wanted = false;
    this.active.stop();
  }

  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    this.active.setQuiet?.(quiet);
  }

  stillSpeaking(): void {
    this.active.stillSpeaking?.();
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

  onRound(handler: (code: string) => void): Disposable {
    this.roundHandlers.add(handler);
    return { dispose: () => this.roundHandlers.delete(handler) };
  }

  dispose(): void {
    for (const bridge of this.bridges) bridge.dispose();
    this.bridges = [];
    this.active.dispose();
    this.resultHandlers.clear();
    this.errorHandlers.clear();
    this.stateHandlers.clear();
    this.roundHandlers.clear();
  }

  /** Subscribes to one recogniser and passes everything on to our own handlers. */
  private listenTo(recognizer: SpeechRecognizer): void {
    this.bridges = [
      recognizer.onResult((result) => this.resultHandlers.forEach((handler) => handler(result))),
      recognizer.onStateChange((listening) =>
        this.stateHandlers.forEach((handler) => handler(listening)),
      ),
      recognizer.onError((error) => this.handleError(error)),
    ];
    const rounds = recognizer.onRound?.((code) =>
      this.roundHandlers.forEach((handler) => handler(code)),
    );
    if (rounds) this.bridges.push(rounds);
  }

  private handleError(error: SpeechError): void {
    if (!this.swapOn.has(error.code) || this.swapped) {
      this.errorHandlers.forEach((handler) => handler(error));
      return;
    }

    // A dead key, a wrong key, or a spent month. None of them is the child's
    // doing and none is worth telling them about: the game simply starts
    // hearing the other way, tone and all, and the answer they are about to
    // give is heard.
    this.swapped = true;
    // Not «to the browser» any more: this runs in both directions now, and a
    // log line that names the wrong destination is worse than one that names
    // none — it sends the next person reading it the wrong way entirely.
    this.logger.warn('hearing fell back to the other way', {
      why: error.message,
      code: error.code,
    });
    for (const bridge of this.bridges) bridge.dispose();
    this.bridges = [];
    this.active.dispose();

    this.active = this.makeFallback();
    this.listenTo(this.active);
    this.active.setQuiet?.(this.quiet);
    if (this.wanted) this.active.start();
  }
}
