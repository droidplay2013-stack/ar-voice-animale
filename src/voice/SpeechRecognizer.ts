import type { Disposable } from '@/core/Disposable';

export interface SpeechResult {
  readonly transcript: string;
  /**
   * The engine's other readings of the same sound, best first and including
   * `transcript`.
   *
   * Worth having because the question is **closed**: four letters, or one
   * short list of commands. A free-text consumer has to take the engine's
   * first guess because it has no way to judge the rest, but a matcher that
   * knows what the answer could be can look down the list — and the right
   * answer is often second, beaten by a common word that is not an answer to
   * anything.
   */
  readonly alternatives: readonly string[];
  readonly confidence: number;
  /** False while the engine is still refining the sentence. */
  readonly isFinal: boolean;
}

export enum SpeechErrorCode {
  NotSupported = 'not-supported',
  PermissionDenied = 'permission-denied',
  NoSpeech = 'no-speech',
  Network = 'network',
  Aborted = 'aborted',
  Unknown = 'unknown',
}

export interface SpeechError {
  readonly code: SpeechErrorCode;
  readonly message: string;
}

/**
 * Speech-to-text provider contract (implemented in phase 7 by
 * `WebSpeechRecognizer`, backed by the browser's Web Speech API).
 *
 * The rest of the game only knows this interface, so the provider can be
 * replaced by a cloud STT service without touching game code — and a fake
 * implementation can drive the whole command pipeline in tests.
 */
export interface SpeechRecognizer extends Disposable {
  readonly isSupported: boolean;
  readonly isListening: boolean;
  /** BCP-47 locale, e.g. `ar-SA`. */
  readonly locale: string;

  start(): void;
  /**
   * Optional: hold back any restart while the phone itself is talking.
   *
   * A provider that makes no sound on starting has nothing to implement.
   */
  setQuiet?(quiet: boolean): void;
  stop(): void;

  /**
   * Optional: the child is still thinking, so do not give up on them yet.
   *
   * A provider that never gives up has nothing to implement.
   */
  stillSpeaking?(): void;

  /**
   * Optional: one listening round ended, with the code that ended it.
   *
   * Only the developer panel reads these, and only to tell «the child was not
   * heard» from «the child said nothing» — two faults that look identical from
   * outside and need different fixes.
   */
  onRound?(handler: (code: string) => void): Disposable;

  onResult(handler: (result: SpeechResult) => void): Disposable;
  onError(handler: (error: SpeechError) => void): Disposable;
  onStateChange(handler: (listening: boolean) => void): Disposable;
}
