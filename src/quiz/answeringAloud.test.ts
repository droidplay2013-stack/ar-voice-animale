import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARABIC_LETTERS } from '@/config/arabic';
import { gameConfig } from '@/config/gameConfig';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { WebSpeechRecognizer } from '@/voice/WebSpeechRecognizer';
import { VoiceAnswering } from './VoiceAnswering';

/**
 * The quiz and the **real** recogniser, driven together through a question.
 *
 * This is the gap every other test in the project leaves open. The
 * recogniser's own tests drive a fake engine directly; the quiz's drive a fake
 * recogniser. Nothing drove the pair — and the pair is where the microphone is
 * actually opened and closed: `setPhase` wants it, `setTalking` asks it to go
 * quiet, the guide's line ends, a silence is retried or it gives up. Every
 * change made for the beeping moved one of those, and a test of either half
 * alone would still have passed.
 *
 * So what is asserted here is not a unit's behaviour. It is the one thing the
 * mode promises: **when the child speaks, the engine is listening.**
 */

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** `MAX_EMPTY_DELAY_MS`, plus room: the restart delay grows with each silent round. */
const ROUND_GAP_MS = 3200;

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

  /** A quiet room, which Chrome reports as an error and then an end. */
  silentRound(): void {
    if (!this.running) return;
    this.onerror?.({ error: 'no-speech' });
    this.end();
  }

  /** The child speaks. Returns false if nothing was listening to hear it. */
  hear(said: string): boolean {
    if (!this.running) return false;
    this.onresult?.({
      resultIndex: 0,
      results: {
        length: 1,
        0: { isFinal: true, length: 1, 0: { transcript: said, confidence: 0.9 } },
      },
    });
    return true;
  }

  private end(): void {
    if (!this.running) return;
    this.running = false;
    this.onend?.();
  }
}

/** The quiz as `Game` wires it: a real recogniser, and the phase fan-out. */
function openQuestion(): {
  voice: VoiceAnswering;
  engine: FakeEngine;
  answers: string[];
  unheard: string[];
  ask: () => void;
} {
  const answers: string[] = [];
  const unheard: string[] = [];
  const recognizer = new WebSpeechRecognizer(silent(), {
    locale: 'ar-SA',
    autoRestart: true,
    interimResults: true,
    // Read from the config rather than written here, so the number this test
    // proves sufficient is the number the game actually runs with. A copy
    // would let the game be lowered again with this still passing, which is
    // precisely how the ears came to close mid-question.
    silenceBudget: gameConfig.voice.questionSilenceBudget,
  });
  const voice = new VoiceAnswering(silent(), recognizer, {
    alphabet: ARABIC_LETTERS,
    onAnswer: (letter) => answers.push(letter),
    onNotUnderstood: (said) => unheard.push(said),
  });

  // Exactly what `LetterQuizSession` does per question, in its order: the
  // phase, the choices, then the guide's line over the top of both.
  //
  // **And then the child's press.** This is the browser's recogniser, which
  // plays Android's listening tone on every session it opens — so the quiz no
  // longer opens it by itself; the chip does. See `listeningPolicy`. The press
  // belongs in the harness rather than in each test because it is now part of
  // «a question is standing» on this path, exactly as the phase and the choices
  // are, and `nothingListensUntilTheChildAsks` below is what holds that honest.
  const ask = (): void => {
    voice.setPhase('waiting');
    voice.setChoices(['ج', 'س', 'ق', 'ب']);
    voice.setTalking(true);
    vi.advanceTimersByTime(1200); // «ما هذا الحرف؟»
    voice.setTalking(false);
    voice.listenAgain();
    vi.advanceTimersByTime(600); // the pause before a child starts
  };

  return { voice, engine: FakeEngine.last as FakeEngine, answers, unheard, ask };
}

describe('answering the Arabic quiz out loud', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeEngine.last = undefined;
    (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition = FakeEngine;
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition;
  });

  it('opens nothing at all until the child asks it to', () => {
    // **The second of the two systems**, asked for as «النظام الثاني عند فشل
    // الأول يكون الكلام فقط بضغطة زر حتى لا تزعجني الطنطنة». Every session this
    // recogniser opens plays a tone the page cannot mute, so a question that
    // opened the ears by itself chimed at a child who might still be reading
    // it. Now the tone only ever follows a press, which is the one thing it
    // could usefully mean.
    const { voice, engine } = openQuestion();
    voice.setPhase('waiting');
    voice.setChoices(['ج', 'س', 'ق', 'ب']);
    vi.advanceTimersByTime(5000);

    expect(engine.running, 'it chimed without being asked').toBe(false);
    expect(engine.starts).toBe(0);

    voice.listenAgain();
    vi.advanceTimersByTime(1200);

    expect(engine.running).toBe(true);
    expect(engine.starts).toBe(1);
  });

  it('needs a fresh press for a fresh question', () => {
    // One press, one question. A press that carried over would chime at the
    // child on a question they had not asked to answer yet.
    const { voice, engine, ask } = openQuestion();
    ask();
    expect(engine.running).toBe(true);

    voice.setPhase('correct');
    voice.setPhase('waiting');
    voice.setChoices(['ج', 'س', 'ق', 'ب']);
    vi.advanceTimersByTime(5000);

    expect(engine.running).toBe(false);
  });

  it('is listening by the time the child answers', () => {
    const { engine, answers, ask } = openQuestion();
    ask();

    // The whole mode in one line. Everything else here is a way of losing it.
    expect(engine.running, 'nothing was listening when the child spoke').toBe(true);
    expect(engine.hear('جيم')).toBe(true);
    expect(answers).toEqual(['ج']);
  });

  it('is listening in the language of the letters', () => {
    const { engine, ask } = openQuestion();
    ask();
    // An empty `lang` is not a harmless default: the engine falls back to the
    // browser's own language, which on a laptop is usually English, and every
    // Arabic letter name comes back as nonsense that no matcher can rescue.
    expect(engine.lang).toBe('ar-SA');
  });

  it('is still listening after the child has thought about it for a while', () => {
    const { engine, answers, ask } = openQuestion();
    ask();

    // Four rounds of a quiet room while a five-year-old looks at the table.
    // The budget that stops the phone chiming must not be spent *within* one
    // question, or the ears close while the question is still standing.
    //
    // A whole backoff ceiling per round: the recogniser waits longer after each
    // silent round — that is what spreads the tones out instead of firing them
    // back to back — so a fixed small advance would land between two rounds and
    // report the ears as closed when they are only about to reopen.
    for (let round = 0; round < 4; round++) {
      engine.silentRound();
      vi.advanceTimersByTime(ROUND_GAP_MS);
    }

    expect(engine.hear('جيم'), 'the ears closed while the question stood').toBe(true);
    expect(answers).toEqual(['ج']);
  });

  it('is listening again on the next question', () => {
    const { voice, engine, answers, ask } = openQuestion();
    ask();
    engine.hear('جيم');

    voice.setPhase('correct');
    voice.setTalking(true);
    vi.advanceTimersByTime(2000); // «أحسنت! هذا حرف جيم»
    voice.setTalking(false);
    ask();

    expect(engine.running, 'the second question was never listened to').toBe(true);
    expect(engine.hear('سين')).toBe(true);
    expect(answers).toEqual(['ج', 'س']);
  });

  it('is listening again after a wrong answer, with no second press', () => {
    const { voice, engine, answers, ask } = openQuestion();
    ask();
    engine.hear('سين');

    // What `LetterQuizSession` does with a wrong letter: the line, then this.
    voice.setTalking(true);
    voice.tryAgain();
    vi.advanceTimersByTime(1500);
    expect(engine.running, 'it chimed over the genie').toBe(false);
    voice.setTalking(false);
    vi.advanceTimersByTime(600);

    expect(engine.hear('جيم'), 'a wrong answer left the game deaf').toBe(true);
    expect(answers).toEqual(['س', 'ج']);
  });

  it('does not answer its own question from the guide speaking', () => {
    const { engine, answers, voice } = openQuestion();
    voice.setPhase('waiting');
    voice.setChoices(['ج', 'س', 'ق', 'ب']);
    voice.setTalking(true);
    vi.advanceTimersByTime(1200);

    // The praise names the letter — «أحسنت! هذا حرف جيم» — and it comes out of
    // the same phone the microphone is on.
    engine.hear('هذا حرف جيم');
    expect(answers).toEqual([]);
  });

  it('takes a letter that is not on the table as a wrong answer', () => {
    const { engine, answers, unheard, ask } = openQuestion();
    ask();
    engine.hear('راء');
    // Heard perfectly well, and wrong. «لا، ليس هذا الحرف» is the reply to
    // that, and it is what an answer that is not the asked letter gets.
    expect(answers).toEqual(['ر']);
    expect(unheard).toEqual([]);
  });

  it('reports what it heard when it could not read it', () => {
    const { engine, unheard, ask } = openQuestion();
    ask();
    engine.hear('بدي مي');
    // The words, not just the fact. Passing them on is what lets anything —
    // the screen, the proxy — say something better than «لم أسمعك».
    expect(unheard).toEqual(['بدي مي']);
  });
});
