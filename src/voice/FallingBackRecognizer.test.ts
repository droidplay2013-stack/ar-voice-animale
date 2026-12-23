import { describe, expect, it } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { FallingBackRecognizer } from './FallingBackRecognizer';
import {
  SpeechErrorCode,
  type SpeechError,
  type SpeechRecognizer,
  type SpeechResult,
} from './SpeechRecognizer';

/**
 * What happens when the way the game hears stops working mid-session.
 *
 * The failure being prevented is specific and bad: a key revoked at the
 * dashboard, or a month's quota spent, leaves a game that records every answer
 * a child gives and has all of them refused — hearing *nothing*, which is
 * strictly worse than the chiming it replaced.
 */
const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

class StubRecognizer implements SpeechRecognizer {
  isSupported = true;
  isListening = false;
  locale = 'ar-SA';
  chimes = false;
  started = 0;
  quiet: boolean | undefined;
  disposed = false;

  private results = new Set<(result: SpeechResult) => void>();
  private errors = new Set<(error: SpeechError) => void>();
  private states = new Set<(listening: boolean) => void>();
  private rounds = new Set<(code: string) => void>();

  start(): void {
    this.started++;
    this.isListening = true;
    this.states.forEach((handler) => handler(true));
  }
  stop(): void {
    this.isListening = false;
  }
  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
  }
  onResult(handler: (result: SpeechResult) => void) {
    this.results.add(handler);
    return { dispose: () => this.results.delete(handler) };
  }
  onError(handler: (error: SpeechError) => void) {
    this.errors.add(handler);
    return { dispose: () => this.errors.delete(handler) };
  }
  onStateChange(handler: (listening: boolean) => void) {
    this.states.add(handler);
    return { dispose: () => this.states.delete(handler) };
  }
  onRound(handler: (code: string) => void) {
    this.rounds.add(handler);
    return { dispose: () => this.rounds.delete(handler) };
  }
  dispose(): void {
    this.disposed = true;
  }

  say(text: string): void {
    this.results.forEach((handler) =>
      handler({ transcript: text, alternatives: [text], confidence: 1, isFinal: true }),
    );
  }
  fail(code: SpeechErrorCode, message = 'no'): void {
    this.errors.forEach((handler) => handler({ code, message }));
  }
  round(code: string): void {
    this.rounds.forEach((handler) => handler(code));
  }
}

function build(swapOn?: readonly string[]): {
  ears: FallingBackRecognizer;
  first: StubRecognizer;
  second: StubRecognizer;
  heard: string[];
  errors: SpeechErrorCode[];
  rounds: string[];
} {
  const first = new StubRecognizer();
  const second = new StubRecognizer();
  const ears = swapOn
    ? new FallingBackRecognizer(silent(), first, () => second, swapOn)
    : new FallingBackRecognizer(silent(), first, () => second);
  const heard: string[] = [];
  const errors: SpeechErrorCode[] = [];
  const rounds: string[] = [];
  ears.onResult((result) => heard.push(result.transcript));
  ears.onError((error) => errors.push(error.code));
  ears.onRound((code) => rounds.push(code));
  return { ears, first, second, heard, errors, rounds };
}

describe('hearing that falls back rather than going deaf', () => {
  it('swaps on the code it was told to, not on a hard-coded one', () => {
    // **The reverse direction.** This wrapper was built to carry the server's
    // ears falling back to the browser's, where the trigger is a refused key.
    // It now carries the other direction too — the browser's ears falling back
    // to the server's, where the trigger is `network`, meaning Chrome could not
    // reach the service that does the actual recognising. One mechanism, two
    // triggers, named by whoever builds it rather than fixed in here.
    const { ears, first, second } = build([SpeechErrorCode.Network]);
    ears.start();

    first.fail(SpeechErrorCode.Network, 'Google is unreachable from here');

    expect(ears.usingFallback).toBe(true);
    expect(second.started).toBe(1);
    ears.dispose();
  });

  it('reports the codes it was not told to swap on', () => {
    // The wrapper must not become a place where failures disappear. A browser
    // configured to swap on `network` still has to pass a refused microphone
    // straight through to whoever shows it, untouched.
    const { ears, first, errors, second } = build([SpeechErrorCode.Network]);
    ears.start();

    first.fail(SpeechErrorCode.PermissionDenied, 'no');

    expect(errors).toEqual([SpeechErrorCode.PermissionDenied]);
    expect(ears.usingFallback).toBe(false);
    expect(second.started).toBe(0);
    ears.dispose();
  });

  it('passes everything through while the first way works', () => {
    const { ears, first, heard, rounds } = build();
    ears.start();
    first.say('اجلس');
    first.round('heard');

    expect(heard).toEqual(['اجلس']);
    expect(rounds).toEqual(['heard']);
    expect(ears.usingFallback).toBe(false);
    ears.dispose();
  });

  it('switches when the key dies in the middle of playing', () => {
    const { ears, first, second } = build();
    ears.start();

    first.fail(SpeechErrorCode.NotSupported, 'the service refused');

    expect(ears.usingFallback).toBe(true);
    expect(first.disposed).toBe(true);
    // Listening again, not waiting to be asked: the child is mid-answer.
    expect(second.started).toBe(1);
    ears.dispose();
  });

  it('admits it chimes again once it has fallen back', () => {
    // **The fact the studio's hold is keyed on.** Silent ears mean the child
    // never has to press anything to be heard; chiming ears mean they do. It
    // is read from the live recogniser rather than from how the session
    // started, because a swap changes the answer — and a stale `false` here is
    // a mode that lets the tone back in with no way to stop it.
    const { ears, first, second } = build();
    second.chimes = true;
    expect(ears.chimes).toBe(false);

    ears.start();
    first.fail(SpeechErrorCode.NotSupported);

    expect(ears.chimes).toBe(true);
    ears.dispose();
  });

  it('keeps hearing the child after the switch, through the same handler', () => {
    // The caller subscribed once. It must not have to know a swap happened.
    const { ears, first, second, heard } = build();
    ears.start();
    first.fail(SpeechErrorCode.NotSupported);

    second.say('تعال');

    expect(heard).toEqual(['تعال']);
    ears.dispose();
  });

  it('does not tell the child a key expired', () => {
    // Not their doing, and nothing they can act on. The game simply starts
    // hearing the other way, tone and all.
    const { ears, first, errors } = build();
    ears.start();
    first.fail(SpeechErrorCode.NotSupported);

    expect(errors).toEqual([]);
    ears.dispose();
  });

  it('still reports the faults a child or a parent can act on', () => {
    const { ears, first, errors } = build();
    ears.start();
    first.fail(SpeechErrorCode.PermissionDenied);
    first.fail(SpeechErrorCode.Network);

    expect(errors).toEqual([SpeechErrorCode.PermissionDenied, SpeechErrorCode.Network]);
    ears.dispose();
  });

  it('swaps once, and never tries the dead key again', () => {
    // A second attempt on a dead key is another refused answer with a child
    // still waiting. There is nothing to retry: the browser needs no key.
    const { ears, first, second, errors } = build();
    ears.start();
    first.fail(SpeechErrorCode.NotSupported);
    second.fail(SpeechErrorCode.NotSupported);

    expect(ears.usingFallback).toBe(true);
    // The second refusal is reported rather than swallowed, because there is
    // no third way to hear and silence would hide a real fault.
    expect(errors).toEqual([SpeechErrorCode.NotSupported]);
    ears.dispose();
  });

  it('carries the quiet window across, so the genie is not transcribed', () => {
    const { ears, first, second } = build();
    ears.start();
    ears.setQuiet(true);
    first.fail(SpeechErrorCode.NotSupported);

    expect(second.quiet).toBe(true);
    ears.dispose();
  });

  it('does not start the fallback if nothing was listening', () => {
    // A mode that had stopped must not be woken by a key expiring.
    const { ears, first, second } = build();
    first.fail(SpeechErrorCode.NotSupported);

    expect(second.started).toBe(0);
    ears.dispose();
  });
});
