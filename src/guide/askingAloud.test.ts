import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRAWABLES } from '@/config/drawables';
import { gameConfig } from '@/config/gameConfig';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { WebSpeechRecognizer } from '@/voice/WebSpeechRecognizer';
import { hearDrawableAmong } from './hearDrawable';
import { isLeadIn } from './leadIn';
import { studioNeedsTap } from './studioTurn';

/**
 * The studio and the **real** recogniser, driven together through a turn.
 *
 * The matcher's own tests prove it can turn «ارسملي قطة» into the cat; they
 * cannot prove anything is listening when the child says it, and that is the
 * half that was missing — the mode had no microphone at all. A matcher nobody
 * feeds is the same thing to a child as no matcher.
 *
 * So what is asserted here is not a unit's behaviour but the promise: **when
 * the child asks, the engine is open.** Modelled on `quiz/answeringAloud.test.ts`
 * for exactly the reason that one exists: the pair is where the microphone is
 * opened and closed, and a test of either half alone passes while the mode is
 * deaf.
 */

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/**
 * Long enough for any restart the recogniser might schedule.
 *
 * `MAX_EMPTY_DELAY_MS`, plus room: the delay grows with each silent round, so
 * a fixed small advance stops being a round and starts being a snapshot of the
 * gap between two.
 */
const ROUND_GAP_MS = 3200;
const HANDOVER_MS = 250;

/** Chrome's recognition object, enough of it to be opened and to hear. */
class FakeEngine {
  static last: FakeEngine | undefined;

  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 0;
  starts = 0;
  running = false;

  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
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

  abort(): void {
    if (!this.running) return;
    this.onerror?.({ error: 'aborted' });
    this.end();
  }

  silentRound(): void {
    if (!this.running) return;
    this.onerror?.({ error: 'no-speech' });
    this.end();
  }

  hear(...readings: string[]): boolean {
    if (!this.running) return false;
    // Several readings of the one utterance, best first, as Chrome returns
    // them under `maxAlternatives`. The single-reading shape this used to send
    // is what let the studio ship reading the top guess alone.
    const result: Record<string | number, unknown> = {
      isFinal: true,
      length: readings.length,
    };
    readings.forEach((said, k) => {
      result[k] = { transcript: said, confidence: 0.9 - k * 0.1 };
    });
    this.onresult?.({ resultIndex: 0, results: { length: 1, 0: result } });
    return true;
  }

  private end(): void {
    if (!this.running) return;
    this.running = false;
    this.onend?.();
  }
}

/**
 * The studio's ears as `Game` wires them.
 *
 * `phase` and `talking` stand in for the two facts `Game` feeds the recogniser:
 * `DrawingSession`'s phase, and whether the genie's voice is playing.
 */
function openStudio(): {
  engine: FakeEngine;
  asked: string[];
  declined: string[];
  /** The genie asks «ماذا نرسم؟» and stops, which is the child's turn. */
  invite: () => void;
  listen: () => void;
  talking: (talking: boolean) => void;
  drew: () => void;
  itIsTheChildsTurn: () => void;
  tap: () => void;
} {
  const asked: string[] = [];
  const declined: string[] = [];
  const recognizer = new WebSpeechRecognizer(silent(), {
    locale: gameConfig.voice.locale,
    autoRestart: gameConfig.voice.autoRestart,
    interimResults: gameConfig.voice.interimResults,
    // Read from the config, not restated: the genie waits on the child with no
    // timer at all, so this is the standing-question budget. A copy here would
    // let the game be lowered again with this test still green, which is how
    // the quiz's ears came to close mid-question.
    silenceBudget: gameConfig.voice.questionSilenceBudget,
  });

  // `Game`'s own fact about the genie's voice, mirrored rather than restated.
  // A harness that leaves it out passes while the mode hears itself, which is
  // how the single-reading `hear()` below came to ship.
  let talkingNow = false;

  recognizer.onResult((result) => {
    if (!result.isFinal) return;
    if (talkingNow) return;
    // `Game.drawWhatWasAsked`, exactly: every reading, not the top one, and
    // half a sentence is not a request that failed.
    const drawable = hearDrawableAmong(result.alternatives, DRAWABLES);
    if (drawable) {
      asked.push(drawable.id);
      return;
    }
    if (result.alternatives.some((reading) => isLeadIn(reading))) {
      recognizer.stillSpeaking();
      return;
    }
    declined.push(result.transcript);
  });

  // `Game`'s hold: once a shape has been drawn, nothing but a tap opens the
  // ears again. Mirrored here rather than restated, because the hold lives in
  // three places in `Game` — the phase, the end of the genie's line, and the
  // frame-loop watchdog — and a harness that models none of them passes while
  // the tone is back.
  let drewSomething = false;
  let tapped = false;
  /**
   * A shape has appeared, so the child's next turn is theirs to take — and the
   * tap that bought this one is spent. `Game` keys both on the shape being
   * *visible*, not on the request being accepted.
   */
  const drew = (): void => {
    drewSomething = true;
    tapped = false;
  };
  const itIsTheChildsTurn = (): void => {
    // **The game's own rule, called — not restated.** It used to be copied
    // here, and the copy is what let the hold be lifted on silent ears in
    // `Game` while this harness went on holding it.
    if (studioNeedsTap({ drewSomething, tapped, chimes: recognizer.chimes })) {
      // Stopped, not merely left unopened: the recogniser restarts itself
      // whenever a session ends, so not calling `start()` holds nothing back.
      recognizer.stop();
      return;
    }
    recognizer.start();
  };
  const tap = (): void => {
    tapped = true;
    itIsTheChildsTurn();
  };

  const listen = (): void => recognizer.start();
  const talking = (value: boolean): void => {
    talkingNow = value;
    recognizer.setQuiet(value);
  };

  const invite = (): void => {
    // `Game`'s order: the phase reaches `waiting` and opens the ears, then the
    // genie's line plays over the top of that and closes them, then the line
    // ends and opens them again.
    listen();
    talking(true);
    vi.advanceTimersByTime(1400); // «ماذا نرسم الآن؟»
    talking(false);
    listen();
    vi.advanceTimersByTime(600); // the pause before a child starts
  };

  return {
    engine: FakeEngine.last as FakeEngine,
    asked,
    declined,
    invite,
    listen,
    talking,
    drew,
    itIsTheChildsTurn,
    tap,
  };
}

describe('asking the studio out loud', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEngine.last = undefined;
    (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition = FakeEngine;
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('is listening by the time the child asks', () => {
    const { engine, asked, invite } = openStudio();
    invite();

    // The whole feature in one line. Everything else here is a way of losing it.
    expect(engine.running, 'nothing was listening when the child asked').toBe(true);
    expect(engine.hear('ارسم لي قطة')).toBe(true);
    expect(asked).toEqual(['cat']);
  });

  it('does not listen to the genie saying its own line', () => {
    const { engine, invite, talking, listen } = openStudio();
    invite();

    talking(true);

    // What the microphone picks up while the phone is speaking is the phone,
    // and Android charges a tone for the session that hears it.
    expect(engine.running).toBe(false);
    listen();
    expect(engine.running).toBe(false);
  });

  it('opens again when the genie stops', () => {
    const { engine, invite, talking, listen } = openStudio();
    invite();
    talking(true);

    talking(false);
    listen();
    vi.advanceTimersByTime(600);

    expect(engine.running).toBe(true);
  });

  it('is still listening after a child has thought about it for a while', () => {
    const { engine, invite } = openStudio();
    invite();

    // Four silent rounds, which is a child looking at the dust and deciding.
    // The genie puts no timer on this at all, so the ears must not either.
    //
    // A whole backoff ceiling per round: the recogniser now waits longer after
    // each silent round, which is what spreads the tones out, and a test that
    // advanced a fixed 600 ms would report the ears as closed when they are
    // merely between rounds.
    for (let i = 0; i < 4; i++) {
      engine.silentRound();
      vi.advanceTimersByTime(ROUND_GAP_MS);
    }

    expect(engine.running, 'the ears closed while the genie was still waiting').toBe(true);
    expect(engine.hear('ارسملي نجمة')).toBe(true);
  });

  it('can be reopened by a tap after the ears have given up', () => {
    const { engine, invite, listen, asked } = openStudio();
    invite();
    for (let i = 0; i < gameConfig.voice.questionSilenceBudget + 2; i++) {
      engine.silentRound();
      vi.advanceTimersByTime(ROUND_GAP_MS);
    }
    expect(engine.running).toBe(false);

    // `ui:listen-again`, which is the chip in the HUD.
    listen();
    vi.advanceTimersByTime(600);

    expect(engine.running).toBe(true);
    expect(engine.hear('ارسملي شجرة')).toBe(true);
    expect(asked).toEqual(['tree']);
  });

  it('reports a request it heard and cannot draw, rather than ignoring it', () => {
    const { engine, asked, declined, invite } = openStudio();
    invite();

    engine.hear('ارسملي حصان');

    // Heard perfectly; there is no horse in the table. Saying so is the
    // difference between a genie that cannot and one that is broken.
    expect(asked).toEqual([]);
    expect(declined).toEqual(['ارسملي حصان']);
  });

  it('draws the request the engine ranked second', () => {
    // The reported failure: the child read the chip aloud — «ارسم لي قطة» —
    // and the genie said out loud that it did not know how to draw it. The
    // engine returns five readings of every utterance for exactly this reason
    // and the studio was looking at one of them, so a request sitting a rank
    // down was declined as if it had never been said.
    const { engine, asked, declined, invite } = openStudio();
    invite();

    engine.hear('ارسم لي خطة', 'ارسم لي قطة');

    expect(asked).toEqual(['cat']);
    expect(declined).toEqual([]);
  });

  it('lets the child finish a sentence Chrome cut in half', () => {
    // Chrome settles on a pause, not on a sentence. «ارسم لي… نجمة» arrives as
    // two finals, and the genie used to answer the first one out loud — over
    // the half the child was still saying.
    const { engine, asked, declined, invite } = openStudio();
    invite();

    engine.hear('ارسم لي');
    expect(declined).toEqual([]);
    expect(asked).toEqual([]);

    // And the ears are back on the ordinary delay, not the pause that waits
    // for an answer: nothing is about to answer half a sentence, and the rest
    // of it is being said right now.
    engine.stop();
    vi.advanceTimersByTime(140);
    expect(engine.running).toBe(true);

    expect(engine.hear('نجمة')).toBe(true);
    expect(asked).toEqual(['star']);
  });

  it('still answers a request for something it does not have', () => {
    // The opposite error, and the worse one: if half a sentence and an unknown
    // request look the same, the genie goes silent on «ارسم لي حصان» and the
    // child learns that speaking does not work.
    const { engine, asked, declined, invite } = openStudio();
    invite();

    engine.hear('ارسم لي حصان');

    expect(asked).toEqual([]);
    expect(declined).toEqual(['ارسم لي حصان']);
  });

  it('opens itself on the first turn, so the mode is not silent until pressed', () => {
    const { engine, invite } = openStudio();

    invite();

    // Nothing has taught the child that the chip is a button yet, and a mode
    // that does nothing until pressed is a mode that looks broken.
    expect(engine.running).toBe(true);
    engine.stop();
  });

  it('waits for a tap once a shape has been drawn', () => {
    const { engine, invite, drew, itIsTheChildsTurn, tap } = openStudio();
    invite();
    engine.stop();

    // The genie has drawn something and asked again. The ears must not open on
    // their own: the tone would land on a child still playing with the shape,
    // and it reads as «say something now».
    drew();
    itIsTheChildsTurn();
    vi.advanceTimersByTime(ROUND_GAP_MS);
    expect(engine.running).toBe(false);

    tap();
    vi.advanceTimersByTime(HANDOVER_MS + 40);

    expect(engine.running).toBe(true);
    expect(engine.hear('ارسملي شجرة')).toBe(true);
  });

  it('keeps a tap that was taken while the genie was still talking', () => {
    const { engine, drew, itIsTheChildsTurn, tap, talking } = openStudio();
    drew();

    // `Game`'s order at the end of a shape: «ماذا نرسم الآن؟» starts playing,
    // and *then* the phase reaches `waiting` and the chip appears. So the
    // window in which «اضغط وتكلّم» first shows up is a window the genie is
    // still talking through — and it is the window a child presses it in.
    talking(true);
    itIsTheChildsTurn();
    expect(engine.running).toBe(false);

    tap();
    // The press cannot open a session yet: `begin()` defers for the speech.
    vi.advanceTimersByTime(HANDOVER_MS + 40);
    expect(engine.running).toBe(false);

    // And here is where it used to be lost: the clip's own end calls back into
    // the hold, which took the ears away again because the tap had already
    // been cleared. The press was undone by the line that invited it.
    talking(false);
    itIsTheChildsTurn();
    vi.advanceTimersByTime(ROUND_GAP_MS);

    expect(engine.running).toBe(true);
    expect(engine.hear('ارسملي نجمة')).toBe(true);
  });

  it('wants the tap again on the turn after that', () => {
    const { engine, invite, drew, itIsTheChildsTurn, tap } = openStudio();
    invite();
    engine.stop();
    drew();
    tap();
    vi.advanceTimersByTime(HANDOVER_MS + 40);
    engine.hear('ارسملي شجرة');
    engine.stop();

    // One tap buys one turn. Otherwise the first press would switch the tone
    // back on for the rest of the session.
    drew();
    itIsTheChildsTurn();
    vi.advanceTimersByTime(ROUND_GAP_MS);

    expect(engine.running).toBe(false);
  });
});