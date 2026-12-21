import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { WebSpeechRecognizer } from './WebSpeechRecognizer';

/**
 * What this file is really about: **on Android every `start()` plays the
 * system's listening tone, and the engine only lets a room be silent for so
 * long.** Those two facts together produced the dog mode's two faults at once
 * — "كثيرا طنطنة" and "الصوت غير فعال" — because the ears were opened at the
 * tap that began the session. The child then spent ten seconds finding a
 * surface and eight more being introduced to the dog, and every silent round
 * in that time cost a tone and a round of the budget. By the first «اجلس» the
 * budget was gone and the dog was deaf.
 *
 * So the counts below are not bookkeeping. `starts` is how many tones the
 * child hears, and the give-up is why the ears must not be opened before there
 * is anything to say.
 */

/** Chrome's recognition object, as much of it as this class touches. */
class FakeEngine {
  static last: FakeEngine | undefined;

  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  /** Chrome's on-device flag: the only setting that silences the system tone. */
  processLocally: boolean | undefined = undefined;

  /** One per listening tone on a real phone. */
  starts = 0;
  running = false;

  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string; message?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  onstart: (() => void) | null = null;

  constructor() {
    FakeEngine.last = this;
  }

  start(): void {
    if (this.running) throw new Error('InvalidStateError');
    this.running = true;
    this.starts += 1;
    this.onstart?.();
  }

  stop(): void {
    this.end();
  }

  /** Chrome reports the cancellation as an error of its own before ending. */
  abort(): void {
    if (!this.running) return;
    this.onerror?.({ error: 'aborted' });
    this.end();
  }

  /** A settled utterance with nothing in it, which Chrome does emit. */
  hearNothing(): void {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: { isFinal: true, length: 1, 0: { transcript: '   ', confidence: 0 } },
      },
    });
  }

  hear(said: string): void {
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: { isFinal: true, length: 1, 0: { transcript: said, confidence: 0.9 } },
      },
    });
  }

  /** A quiet room, which Chrome reports as an error and then an end. */
  silentRound(): void {
    this.onerror?.({ error: 'no-speech' });
    this.end();
  }

  private end(): void {
    if (!this.running) return;
    this.running = false;
    this.onend?.();
  }
}

const RESTART_DELAY_MS = 120;
const ANSWER_DELAY_MS = 600;
const MAX_EMPTY_DELAY_MS = 3000;
const HANDOVER_MS = 250;
const EMPTY_ROUNDS_BEFORE_GIVING_UP = 3;

function makeRecognizer(): WebSpeechRecognizer {
  return new WebSpeechRecognizer(Logger.create(LogLevel.Silent, new MemorySink()), {
    autoRestart: true,
  });
}

/** Lets every pending restart run, and the opening handover with it. */
function settle(): void {
  vi.advanceTimersByTime(HANDOVER_MS + RESTART_DELAY_MS);
}

/**
 * Starts listening and waits out the handover. Most tests below are about what
 * happens once the ears are open, not about the quarter second before that.
 */
function open(ears: WebSpeechRecognizer): void {
  ears.start();
  settle();
}

describe('WebSpeechRecognizer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEngine.last = undefined;
    (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition = FakeEngine;
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('asks again in the phone\u2019s own language before giving the mode up', () => {
    // **«اضغط لاتكلم فتختفي دون ان تميز كلامي او تكتبه».** The English quiz asks
    // for `en-US`; a phone set up in Arabic answers `language-not-supported`,
    // the session dies on the press that opened it, and the chip disappears
    // without a word ever being written down.
    //
    // The English letters already carry the Arabic spelling of every name they
    // are asked by — «بي», «سي», «جاي» — written for exactly this. A mode that
    // can be answered in the phone's language beats one with no voice at all.
    const ears = new WebSpeechRecognizer(Logger.create(LogLevel.Silent, new MemorySink()), {
      locale: 'en-US',
      fallbackLocale: 'ar-SA',
      autoRestart: true,
    });
    const errors: string[] = [];
    ears.onError((error) => errors.push(error.code));
    ears.start();
    vi.advanceTimersByTime(1000);
    expect(FakeEngine.last?.lang).toBe('en-US');

    FakeEngine.last?.onerror?.({ error: 'language-not-supported' });
    FakeEngine.last?.onend?.();
    vi.advanceTimersByTime(1000);

    expect(errors, 'the child was told something had failed').toEqual([]);
    expect(FakeEngine.last?.lang).toBe('ar-SA');
    expect(FakeEngine.last?.running, 'the press bought no listening round').toBe(true);
    ears.dispose();
  });

  it('gives up after the one retry, rather than cycling languages', () => {
    const ears = new WebSpeechRecognizer(Logger.create(LogLevel.Silent, new MemorySink()), {
      locale: 'en-US',
      fallbackLocale: 'ar-SA',
      autoRestart: true,
    });
    const errors: string[] = [];
    ears.onError((error) => errors.push(error.code));
    ears.start();
    vi.advanceTimersByTime(1000);

    FakeEngine.last?.onerror?.({ error: 'language-not-supported' });
    FakeEngine.last?.onend?.();
    vi.advanceTimersByTime(1000);
    // The phone has neither. Now it is a thing the device cannot do, and the
    // four buttons carry the lesson.
    FakeEngine.last?.onerror?.({ error: 'language-not-supported' });

    expect(errors).toEqual(['not-supported']);
    ears.dispose();
  });

  it('treats a missing language pack as a thing it cannot do, not a crash', () => {
    // **«في احزر بالانجليزية يكتب تعذر السمع».** Android answers
    // `language-not-supported` when its recognition service has no pack for the
    // language asked of it — which, on a phone set up in Arabic, is every
    // `en-US` session. In the unknown bucket it reached the screen as a red
    // «تعذّر السمع: language-not-supported»: Arabic, about a code, in front of a
    // child, for a device doing nothing wrong.
    const ears = makeRecognizer();
    const errors: { code: string; message?: string }[] = [];
    ears.onError((error) => errors.push(error));
    ears.start();
    vi.advanceTimersByTime(1000);

    FakeEngine.last?.onerror?.({ error: 'language-not-supported' });

    expect(errors[0]?.code).toBe('not-supported');
    // And no retry: a pack the phone does not have will not arrive between two
    // sessions, and asking again only chimes.
    expect(ears.isListening).toBe(false);
    const attempts = FakeEngine.last?.starts ?? 0;
    vi.advanceTimersByTime(10_000);
    expect(FakeEngine.last?.starts).toBe(attempts);
    ears.dispose();
  });

  it('lets go of the quiet flag if nobody ever does', () => {
    // **The net under the one failure this file cannot recover from.** Nothing
    // but `setQuiet(false)` reopens these ears — no tick, no retry, and the chip
    // is deliberately held back to save a tone — so one missing call means a
    // game that never hears another word, with nothing on screen to say why.
    // The cause found was a guide line cut short whose end was never announced,
    // and it is fixed in `SpeechVoice`; this makes the whole class of mistake
    // cost a few seconds instead of the session.
    const ears = makeRecognizer();
    ears.start();
    vi.advanceTimersByTime(1000);
    const engine = FakeEngine.last;
    expect(engine?.starts).toBe(1);

    ears.setQuiet(true); // the guide starts a line…
    vi.advanceTimersByTime(5000);
    expect(engine?.running, 'it kept listening through the line').toBe(false);

    // …and nothing ever says the line finished.
    vi.advanceTimersByTime(25_000);

    expect(engine?.running, 'the ears never came back').toBe(true);
    ears.dispose();
  });

  it('keeps quiet for as long as the guide really is talking', () => {
    // The net must not fire under a line of ordinary length, or it becomes the
    // very chime over the guide's voice that `setQuiet` exists to prevent.
    const ears = makeRecognizer();
    ears.start();
    vi.advanceTimersByTime(1000);
    const engine = FakeEngine.last;

    ears.setQuiet(true);
    vi.advanceTimersByTime(10_000); // longer than any recorded line
    expect(engine?.running, 'it opened over the guide').toBe(false);

    ears.setQuiet(false);
    vi.advanceTimersByTime(1000);
    expect(engine?.running).toBe(true);
    ears.dispose();
  });

  it('waits for the other holder of the microphone to let go before taking it', () => {
    const ears = makeRecognizer();
    ears.start();
    const engine = FakeEngine.last;

    // **Nothing yet.** The quiz releases the effects' microphone and starts
    // recognition on the same phase change, in the same tick, and `track.stop()`
    // returns just as early as `abort()` does. A session opened inside that
    // window gets a device Android has not finished handing over: it reads
    // silence for its whole life and ends in `no-speech` — a tone for every
    // attempt and not one word heard, which is exactly what came back from the
    // phone.
    vi.advanceTimersByTime(HANDOVER_MS - 20);
    expect(engine?.starts).toBe(0);
    // The game is told at once all the same, so the chip on the screen does not
    // lag a quarter second behind the question.
    expect(ears.isListening).toBe(true);

    vi.advanceTimersByTime(40);
    expect(engine?.starts).toBe(1);
  });

  it('pays the handover once, not again between a child\'s two sentences', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;
    expect(engine?.starts).toBe(1);

    // A restart inside a listening run takes the device from nobody, so it
    // costs the short delay instead. A child speaking in that gap is not heard,
    // and they have no way of knowing there is a gap — so it stays short.
    engine?.silentRound();
    vi.advanceTimersByTime(RESTART_DELAY_MS + 10);
    expect(engine?.starts).toBe(2);
  });

  it('stops chiming at a child who is saying nothing, however long they say it', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;
    expect(engine).toBeDefined();
    expect(engine?.starts).toBe(1);

    // Two minutes of an empty room. Nothing here can make a single tone
    // cheaper — the system plays it, not this code — so the only lever is how
    // many there are, and this is the whole of the answer to «الطنطنة
    // مزعجة»: the ears go quiet on their own instead of chiming on.
    for (let round = 0; round < 60; round++) {
      engine?.silentRound();
      settle();
    }

    expect(engine?.starts).toBeLessThanOrEqual(4);
    expect(ears.isListening).toBe(false);
  });

  it('lets the microphone go after a long enough silence', () => {
    const ears = makeRecognizer();
    const stateChanges: boolean[] = [];
    ears.onStateChange((listening) => stateChanges.push(listening));
    open(ears);
    const engine = FakeEngine.last;

    for (let round = 0; round < EMPTY_ROUNDS_BEFORE_GIVING_UP; round++) {
      engine?.silentRound();
      settle();
    }

    // The last round is not restarted. This is the cap on how many tones a
    // child hears for saying nothing, and the reason it is a small number: the
    // page cannot mute Android's tone, so the only quiet ear is a closed one.
    expect(engine?.starts).toBe(EMPTY_ROUNDS_BEFORE_GIVING_UP);
    expect(ears.isListening).toBe(false);
    expect(stateChanges).toEqual([true, false]);
  });

  it('can be opened again after it has given up, which is the only way back', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;
    for (let round = 0; round < EMPTY_ROUNDS_BEFORE_GIVING_UP; round++) {
      engine?.silentRound();
      settle();
    }
    expect(ears.isListening).toBe(false);

    // `ui:listen-again` is exactly this call. Without it the dog is deaf for
    // the rest of the session and nothing on the screen can change that.
    open(ears);
    expect(engine?.starts).toBe(EMPTY_ROUNDS_BEFORE_GIVING_UP + 1);
    expect(ears.isListening).toBe(true);
  });

  it('does not take a new session while the phone is talking', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;
    expect(engine?.starts).toBe(1);

    ears.setQuiet(true);
    engine?.silentRound();
    settle();
    // No tone over the guide's own line — and nothing listening to hear the
    // guide say «جرّب أن تقول: اجلس» and sit the dog down by itself.
    expect(engine?.starts).toBe(1);
    // Still listening as far as the rest of the game is concerned: this is a
    // pause between sessions, not the microphone being handed back.
    expect(ears.isListening).toBe(true);

    ears.setQuiet(false);
    settle();
    expect(engine?.starts).toBe(2);
  });

  it('ends the session it is holding when the guide takes the floor', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;
    expect(engine?.running).toBe(true);

    ears.setQuiet(true);

    // Not left to end itself somewhere inside the sentence, where it would end
    // on `no-speech` and Android would answer with the error tone. Nothing is
    // lost: what the microphone picks up while the phone talks is the phone,
    // and every caller discards it.
    expect(engine?.running).toBe(false);
    expect(engine?.starts).toBe(1);

    // The tone it costs to open again lands after the line, which is where it
    // means something.
    ears.setQuiet(false);
    settle();
    expect(engine?.starts).toBe(2);
    expect(ears.isListening).toBe(true);
  });

  it('does not spend the silence budget on the guide talking', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;

    // Three lines in a row — a whole lesson step. Each ends the session, and
    // if that counted as a round of hearing nothing the budget would be gone
    // and the dog deaf before the child had been asked anything.
    for (let line = 0; line < 3; line++) {
      ears.setQuiet(true);
      settle();
      ears.setQuiet(false);
      settle();
    }

    // And the budget is still there to be spent on actual silence afterwards,
    // which is the point: the child has not been asked anything yet.
    engine?.silentRound();
    settle();
    expect(ears.isListening).toBe(true);
    expect(engine?.running).toBe(true);
  });

  it('disarms a restart that was already counting down when the guide spoke', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;
    expect(engine?.starts).toBe(1);

    // The ordinary order, and the one that produced the fault: the silence
    // ends the session, a restart is armed, and *then* the guide begins to
    // speak — usually because of that very silence. Un-wanting the restart is
    // not enough; the timer is already running.
    engine?.silentRound();
    ears.setQuiet(true);

    settle();
    settle();
    expect(engine?.starts).toBe(1);

    // And it is not lost, only held: the child is about to be asked something.
    ears.setQuiet(false);
    settle();
    expect(engine?.starts).toBe(2);
  });

  it('does not open the session it was waiting to open if the guide started talking', () => {
    const ears = makeRecognizer();

    // Opened in the gap between asking for the ears and the engine actually
    // taking the device — a quarter second, which is ample time for a line to
    // begin. The call site cannot see this coming, so the engine must.
    ears.start();
    ears.setQuiet(true);
    settle();
    settle();
    const engine = FakeEngine.last;
    expect(engine?.starts).toBe(0);

    ears.setQuiet(false);
    settle();
    expect(engine?.starts).toBe(1);
  });

  it('takes the deferred session the moment the room is quiet again', () => {
    const ears = makeRecognizer();
    open(ears);
    const engine = FakeEngine.last;

    // Quiet asked for *while* a session is running, which is the ordinary
    // order: the guide starts talking and the engine ends a moment later.
    ears.setQuiet(true);
    expect(engine?.starts).toBe(1);
    engine?.silentRound();
    settle();
    expect(engine?.starts).toBe(1);

    ears.setQuiet(false);
    settle();
    expect(engine?.starts).toBe(2);
  });

  it('does not report an utterance with no words in it', () => {
    const ears = makeRecognizer();
    const heard: string[] = [];
    ears.onResult((result) => heard.push(result.transcript));
    ears.start();
    const engine = FakeEngine.last;

    // Chrome settles a final result with an empty transcript, and every
    // listener downstream reads a result it cannot place as a request it
    // cannot grant — so a cough made the genie say out loud that it did not
    // know how to draw it. Silence is not a request.
    engine?.hearNothing();
    expect(heard).toEqual([]);

    engine?.hear('ارسم لي قطة');
    expect(heard).toEqual(['ارسم لي قطة']);

    ears.dispose();
  });

  it('waits for the answer instead of reopening over the child\'s last word', () => {
    const ears = makeRecognizer();
    ears.start();
    settle();
    const engine = FakeEngine.last;
    expect(engine?.starts).toBe(1);

    // Chrome settles the utterance and ends the session, which is one tone.
    // Reopening 120 ms later is a second, and the guide answering a moment
    // after that aborts the session it just opened for a third — a burst over
    // the child's own last word, none of which means anything.
    engine?.hear('ارسم لي قطة');
    engine?.stop();
    vi.advanceTimersByTime(RESTART_DELAY_MS + 20);
    expect(engine?.starts).toBe(1);

    // The guide answers inside the pause and takes the floor: no tone at all.
    ears.setQuiet(true);
    vi.advanceTimersByTime(ANSWER_DELAY_MS);
    expect(engine?.starts).toBe(1);

    // And one tone when the line ends, where it means «your turn».
    ears.setQuiet(false);
    vi.advanceTimersByTime(HANDOVER_MS + 20);
    expect(engine?.starts).toBe(2);

    ears.dispose();
  });

  it('comes back on its own if nothing answers', () => {
    const ears = makeRecognizer();
    ears.start();
    settle();
    const engine = FakeEngine.last;

    engine?.hear('ارسم لي قطة');
    engine?.stop();

    // The pause is a pause, not a latch. An app that does not answer gets its
    // ears back without being asked.
    vi.advanceTimersByTime(ANSWER_DELAY_MS + 20);
    expect(engine?.starts).toBe(2);

    ears.dispose();
  });

  it('answers a pause as fast as ever, and spreads the tones of an empty room', () => {
    const ears = makeRecognizer();
    ears.start();
    settle();
    const engine = FakeEngine.last;
    expect(engine?.starts).toBe(1);

    // The first silent round is a child who paused. Nothing changes for them.
    engine?.silentRound();
    vi.advanceTimersByTime(RESTART_DELAY_MS + 20);
    expect(engine?.starts).toBe(2);

    // The second is a room with nobody answering in it, and each one after
    // waits longer than the last. The tone is charged per start and Chrome ends
    // a session on its own, so this is the only lever there is: ten rounds on a
    // fixed delay arrive as ten tones in a few seconds.
    engine?.silentRound();
    vi.advanceTimersByTime(RESTART_DELAY_MS + 20);
    expect(engine?.starts).toBe(2);
    vi.advanceTimersByTime(MAX_EMPTY_DELAY_MS);
    expect(engine?.starts).toBe(3);

    ears.dispose();
  });

  it('is quick again the moment the child does speak', () => {
    const ears = makeRecognizer();
    ears.start();
    settle();
    const engine = FakeEngine.last;

    engine?.silentRound();
    vi.advanceTimersByTime(MAX_EMPTY_DELAY_MS);
    engine?.silentRound();
    vi.advanceTimersByTime(MAX_EMPTY_DELAY_MS);
    const before = engine?.starts ?? 0;

    // A heard word resets the count, so the backoff cannot accumulate across a
    // conversation and leave a talkative child waiting three seconds a turn.
    // The wait here is the answer pause, not the ceiling — which is the point:
    // 600 ms rather than the 3000 the empty rounds had climbed to.
    engine?.hear('نجمة');
    engine?.silentRound();
    vi.advanceTimersByTime(ANSWER_DELAY_MS + 20);

    expect(engine?.starts).toBe(before + 1);

    ears.dispose();
  });
});

describe('speech that runs on the phone', () => {
  /**
   * The listening tone belongs to Android's recognition service, not to Chrome
   * and not to this game, and no property of the Web Speech API mutes it. Every
   * other guard in this file reduces how *often* it sounds. On-device
   * recognition never calls that service, so there is nothing to chime — it is
   * the only thing that can remove the tone rather than ration it.
   *
   * Its support on Android is disputed, so these tests are about the asking:
   * the game must take it where it exists and be unharmed where it does not.
   */
  function withStatics(statics: Record<string, unknown>): void {
    Object.assign(FakeEngine as unknown as Record<string, unknown>, statics);
  }

  function clearStatics(): void {
    for (const key of ['available', 'install']) {
      delete (FakeEngine as unknown as Record<string, unknown>)[key];
    }
  }

  beforeEach(() => {
    vi.useFakeTimers();
    FakeEngine.last = undefined;
    (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition = FakeEngine;
  });

  afterEach(() => {
    clearStatics();
    vi.useRealTimers();
    delete (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('switches to the phone when the language is already on it', async () => {
    withStatics({ available: () => Promise.resolve('available') });

    const ears = makeRecognizer();
    await Promise.resolve();
    await Promise.resolve();

    // Asked for at a session, not the instant the answer came back: the answer
    // can arrive while a session is already running.
    open(ears);
    expect(FakeEngine.last?.processLocally).toBe(true);
    ears.dispose();
  });

  it('asks for the voice pack when one can be fetched', async () => {
    const install = vi.fn(() => Promise.resolve(true));
    withStatics({ available: () => Promise.resolve('downloadable'), install });

    const ears = makeRecognizer();
    for (let i = 0; i < 6; i++) await Promise.resolve();

    expect(install).toHaveBeenCalled();
    open(ears);
    expect(FakeEngine.last?.processLocally).toBe(true);
    ears.dispose();
  });

  it('stays in the cloud when the voice pack does not install', async () => {
    // Chrome answers 'downloadable' for a pack it then refuses to fetch. The
    // old code read the answer and not the outcome, and handed the lesson to
    // an engine with nothing behind it.
    const install = vi.fn(() => Promise.resolve(false));
    withStatics({ available: () => Promise.resolve('downloadable'), install });

    const ears = makeRecognizer();
    for (let i = 0; i < 6; i++) await Promise.resolve();

    expect(install).toHaveBeenCalled();
    open(ears);
    expect(FakeEngine.last?.processLocally).toBe(false);
    ears.dispose();
  });

  it('leaves a failed on-device session for the cloud, in silence', async () => {
    // **«انا اجب البرنامج على الحاسوب … اضغط للتكلم فتختفي».** Desktop Chrome
    // offers a local pack for `en-US` and for almost nothing else, so the
    // English lesson is the only one that ever takes this road — and a local
    // engine with nothing truly behind it dies on the press that opened it.
    withStatics({ available: () => Promise.resolve('available') });
    const errors: string[] = [];
    const ears = makeRecognizer();
    ears.onError((error) => errors.push(error.code));
    await Promise.resolve();
    await Promise.resolve();

    open(ears);
    expect(FakeEngine.last?.processLocally).toBe(true);

    FakeEngine.last?.onerror?.({ error: 'language-not-supported' });
    FakeEngine.last?.onend?.();
    vi.advanceTimersByTime(1000);

    // The child heard nothing about it, and the next session is a cloud one.
    expect(errors, 'the child was told something had failed').toEqual([]);
    expect(FakeEngine.last?.processLocally).toBe(false);
    expect(FakeEngine.last?.running, 'the press bought no listening round').toBe(true);
    ears.dispose();
  });

  it('gives the cloud the blame the second time', async () => {
    // One retry, not a loop: if the cloud fails at the same thing, the four
    // buttons carry the lesson, exactly as they do without a local pack.
    withStatics({ available: () => Promise.resolve('available') });
    const errors: string[] = [];
    const ears = makeRecognizer();
    ears.onError((error) => errors.push(error.code));
    await Promise.resolve();
    await Promise.resolve();

    open(ears);
    FakeEngine.last?.onerror?.({ error: 'language-not-supported' });
    FakeEngine.last?.onend?.();
    vi.advanceTimersByTime(1000);
    expect(errors).toEqual([]);

    FakeEngine.last?.onerror?.({ error: 'language-not-supported' });
    FakeEngine.last?.onend?.();
    vi.advanceTimersByTime(1000);
    expect(errors).toHaveLength(1);
    ears.dispose();
  });

  it('keeps listening through the cloud when the phone cannot', async () => {
    // The likely answer on Android today. The game must be exactly as it was.
    withStatics({ available: () => Promise.resolve('unavailable') });

    const ears = makeRecognizer();
    await Promise.resolve();
    await Promise.resolve();

    expect(FakeEngine.last?.processLocally).toBeUndefined();
    open(ears);
    FakeEngine.last?.hear('اجلس');
    expect(FakeEngine.last?.starts).toBe(1);
    ears.dispose();
  });

  it('is unharmed when the browser refuses to answer at all', async () => {
    // A policy, an old Chrome, a browser that has the static and throws from
    // it: all the same outcome, which is the one the game already works under.
    withStatics({ available: () => Promise.reject(new Error('NotAllowedError')) });

    const ears = makeRecognizer();
    await Promise.resolve();
    await Promise.resolve();

    expect(FakeEngine.last?.processLocally).toBeUndefined();
    open(ears);
    expect(ears.isListening).toBe(true);
    ears.dispose();
  });

  it('does not reach for statics the browser does not have', () => {
    // Chrome before 139, and every other browser. Constructing must not throw.
    clearStatics();
    const ears = makeRecognizer();

    expect(ears.isSupported).toBe(true);
    expect(FakeEngine.last?.processLocally).toBeUndefined();
    ears.dispose();
  });
});
