import { describe, expect, it } from 'vitest';
import { ARABIC_LETTERS } from '@/config/arabic';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import {
  SpeechErrorCode,
  type SpeechError,
  type SpeechRecognizer,
  type SpeechResult,
} from '@/voice/SpeechRecognizer';
import { VoiceAnswering } from './VoiceAnswering';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** A microphone the test holds the other end of. */
class FakeRecognizer implements SpeechRecognizer {
  readonly isSupported = true;
  readonly locale = 'ar-SA';
  /** Silent by default, like the server's ears: `tick` only acts on those. */
  chimes = false;
  isListening = false;
  /** Every start and stop in order, so the gating can be read off directly. */
  readonly log: string[] = [];
  /** Whether it has been asked to hold back while the phone talks. */
  quiet = false;

  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    this.log.push(quiet ? 'quiet' : 'loud');
  }

  private results = new Set<(r: SpeechResult) => void>();
  private errors = new Set<(e: SpeechError) => void>();
  private states = new Set<(listening: boolean) => void>();

  start(): void {
    if (this.isListening) return;
    this.isListening = true;
    this.log.push('start');
    for (const handler of this.states) handler(true);
  }

  stop(): void {
    if (!this.isListening) return;
    this.isListening = false;
    this.log.push('stop');
    for (const handler of this.states) handler(false);
  }

  /** The child says something, and the engine offers several readings of it. */
  sayAny(readings: readonly string[], isFinal = true): void {
    for (const handler of this.results) {
      handler({
        transcript: readings[0] ?? '',
        alternatives: readings,
        confidence: 0.9,
        isFinal,
      });
    }
  }

  /** The child says something. */
  say(transcript: string, isFinal = true): void {
    for (const handler of this.results) {
      handler({ transcript, alternatives: [transcript], confidence: 0.9, isFinal });
    }
  }

  fail(code: SpeechErrorCode): void {
    for (const handler of this.errors) handler({ code, message: code });
  }

  onResult(handler: (r: SpeechResult) => void) {
    this.results.add(handler);
    return { dispose: () => this.results.delete(handler) };
  }
  onError(handler: (e: SpeechError) => void) {
    this.errors.add(handler);
    return { dispose: () => this.errors.delete(handler) };
  }
  onStateChange(handler: (listening: boolean) => void) {
    this.states.add(handler);
    return { dispose: () => this.states.delete(handler) };
  }
  dispose(): void {}
}

function makeVoice() {
  const mic = new FakeRecognizer();
  const answers: string[] = [];
  let confused = 0;
  let clock = 0;
  const voice = new VoiceAnswering(
    silent(),
    mic,
    {
      alphabet: ARABIC_LETTERS,
      onAnswer: (letter) => answers.push(letter),
      onNotUnderstood: () => (confused += 1),
    },
    () => clock,
  );
  /**
   * Puts it in the state the quiz is in while a question stands, and lets the
   * deaf moment after a new question pass — which is time a child spends
   * looking at the dust anyway, before they say anything at all.
   */
  const ask = (choices = ['ج', 'س', 'ق', 'ب']): void => {
    voice.setTalking(false);
    voice.setPhase('waiting');
    voice.setChoices(choices);
    clock += 1000;
  };
  const pass = (ms: number): void => void (clock += ms);
  return { mic, voice, answers, ask, pass, confused: () => confused };
}

describe('answering out loud', () => {
  it('answers with the letter the child said', () => {
    const { mic, answers, ask } = makeVoice();
    ask();

    mic.say('جيم');

    expect(answers).toEqual(['ج']);
  });

  it('listens only once the question is actually standing', () => {
    const { mic, voice } = makeVoice();

    voice.setPhase('asking');
    voice.setChoices(['ج', 'س', 'ق', 'ب']);
    expect(mic.isListening).toBe(false);

    voice.setPhase('waiting');
    expect(mic.isListening).toBe(true);
  });

  it('opens the ears again on a tap, while the question is still standing', () => {
    const { mic, voice, ask } = makeVoice();
    ask();
    expect(mic.isListening).toBe(true);

    // The engine letting go after a silence it charged three tones for. The
    // question has not gone anywhere: the child is still looking at it.
    mic.stop();
    expect(mic.isListening).toBe(false);

    voice.listenAgain();
    expect(mic.isListening).toBe(true);
  });

  it('does not open the ears on a tap once the question has been answered', () => {
    const { mic, voice, ask } = makeVoice();
    ask();
    mic.say('جيم');
    voice.setPhase('correct');
    expect(mic.isListening).toBe(false);

    // A stray tap during the praise. Listening here would cost a tone for a
    // question nobody is being asked, and hear the guide name the letter.
    voice.listenAgain();
    expect(mic.isListening).toBe(false);
  });

  it('ignores what it hears while the guide is talking', () => {
    const { mic, voice, answers, confused, ask } = makeVoice();
    ask();

    voice.setTalking(true);
    mic.say('جيم');

    // What the microphone picks up while the phone is talking is the phone.
    expect(answers).toEqual([]);
    expect(confused()).toBe(0);
  });

  it("keeps the microphone through the guide line rather than cycling it", () => {
    const { mic, voice, ask } = makeVoice();
    ask();
    // Only the starts and stops: being asked to hold back is logged too, and
    // holding back is precisely what this is checking does *not* cost a cycle.
    const cycles = (): number => mic.log.filter((entry) => entry !== 'quiet' && entry !== 'loud').length;
    const before = cycles();

    voice.setTalking(true);
    voice.setTalking(false);

    // It used to stop and restart here, and that was why answering felt
    // intermittent: the guide speaks the *question*, so the recogniser was
    // being torn down and rebuilt in the second before the child answered, and
    // anything said across the gap was lost. Starting a session takes long
    // enough on a phone to swallow a whole word.
    expect(cycles()).toBe(before);
    expect(mic.isListening).toBe(true);
  });

  it('answers again as soon as the guide stops', () => {
    const { mic, voice, answers, ask } = makeVoice();
    ask();

    voice.setTalking(true);
    mic.say('جيم');
    voice.setTalking(false);
    mic.say('جيم');

    expect(answers).toEqual(['ج']);
  });

  it('does not listen through the celebration', () => {
    const { mic, voice, ask } = makeVoice();
    ask();

    voice.setPhase('correct');

    // A child cheering their own right answer would otherwise be answering the
    // next question with the sound of it.
    expect(mic.isListening).toBe(false);
  });

  it('answers once, however much the child keeps talking', () => {
    const { mic, answers, ask } = makeVoice();
    ask();

    mic.say('جيم');
    mic.say('جيم');
    mic.say('سين');

    expect(answers).toEqual(['ج']);
  });

  it('hears a second answer to the same question after a wrong one', () => {
    // «عندما تحزر الحرف الخطأ اللعبة تتوقف عن التقاط الكلام بعدها». A wrong
    // answer changes no phase, so nothing ever cleared the one-answer latch.
    const { mic, voice, answers, ask, pass } = makeVoice();
    ask();
    mic.say('سين');
    expect(mic.isListening).toBe(false);

    voice.tryAgain();
    expect(mic.isListening).toBe(true);
    // The settled form of the word just judged is not a second answer.
    mic.say('سين');
    expect(answers).toEqual(['س']);

    pass(1000);
    mic.say('جيم');
    expect(answers).toEqual(['س', 'ج']);
  });

  it('does not reopen for another go once the question is over', () => {
    const { mic, voice, ask } = makeVoice();
    ask();
    voice.setPhase('correct');
    voice.tryAgain();
    expect(mic.isListening).toBe(false);
  });

  it('answers the moment it hears the letter, without waiting for the pause', () => {
    const { mic, answers, ask } = makeVoice();
    ask();

    mic.say('جيم', false);

    // Interim results used to be thrown away, on the reasoning that the engine
    // is still thinking and may revise itself. The reasoning was right and the
    // decision was wrong: Android calls an utterance finished only after a
    // second or two of silence, so the child said «جيم», waited, and nothing
    // moved — which reads as a microphone that does not work, and they stop
    // speaking to it.
    //
    // It is safe here in a way it would not be for dictation, because nothing
    // is transcribed. The only question asked of the text is whether one of
    // four letters is named in it, and an engine refining a word it was unsure
    // of does not turn one named letter into a different named letter — an
    // unsure word matched nothing to begin with.
    expect(answers).toEqual(['ج']);
  });

  it('does not answer on the first sound of a longer word', () => {
    const { mic, answers, ask } = makeVoice();
    ask();

    mic.say('س', false);

    // Right for «سين» and wrong for «سمكة», and mid-utterance there is no
    // telling which is coming. One letter has to be the whole of what was said.
    expect(answers).toEqual([]);
    mic.say('سين', false);
    expect(answers).toEqual(['س']);
  });

  it('waits for the end of the word before calling another letter wrong', () => {
    const { mic, answers, ask } = makeVoice();
    ask();
    mic.say('راء', false);
    expect(answers).toEqual([]);
    mic.say('راء', true);
    expect(answers).toEqual(['ر']);
  });

  it('does not nudge the child while they are still speaking', () => {
    const { mic, confused, ask } = makeVoice();
    ask();

    mic.say('مم', false);
    mic.say('ممم', false);

    // Half a word matches nothing, and saying «لم أسمعك» at a child who is
    // mid-syllable is interrupting them. Only a settled phrase counts as a
    // failure to understand.
    expect(confused()).toBe(0);

    mic.say('ماما', true);
    expect(confused()).toBe(1);
  });

  it('asks again rather than guessing when it cannot read what it heard', () => {
    const { mic, answers, confused, ask } = makeVoice();
    ask();

    mic.say('ماما أين الكرة');

    expect(answers).toEqual([]);
    expect(confused()).toBe(1);
    // Still open. Being told "I did not catch that" and getting another go is
    // what keeps a child talking.
    expect(mic.isListening).toBe(true);
  });

  it('gives up on the microphone once it is refused', () => {
    const { mic, voice, ask } = makeVoice();
    ask();

    mic.fail(SpeechErrorCode.PermissionDenied);
    voice.setPhase('waiting');

    // A refusal is final. Asking again produces a second refusal, and on some
    // browsers a second prompt — and the buttons were always there anyway.
    expect(voice.isAvailable).toBe(false);
    expect(mic.isListening).toBe(false);
  });

  it('is deaf for a moment after a new question appears', () => {
    const { mic, voice, answers } = makeVoice();
    voice.setTalking(false);
    voice.setPhase('waiting');
    voice.setChoices(['ج', 'س', 'ق', 'ب']);

    mic.say('جيم');

    // The recogniser settles an utterance a second or two after the speaking
    // stops, so a word said while the *previous* letter was still on the table
    // arrives after the next question has gone up and answers it instantly.
    // From outside that looks like the quiz racing ahead on its own, which is
    // exactly what it was reported as.
    expect(answers).toEqual([]);
  });

  it('hears the child as soon as that moment has passed', () => {
    const { mic, answers, ask } = makeVoice();
    ask();

    mic.say('جيم');

    expect(answers).toEqual(['ج']);
  });

  it("looks past the engine first guess", () => {
    const { mic, answers, ask } = makeVoice();
    ask();

    // What an engine actually returns: an ordinary word on top, because it is
    // a common word, and the letter underneath. A free-text consumer has to
    // take the first — it cannot judge the rest — but the question here is
    // closed, so looking down the list costs nothing and is often the
    // difference between being heard and not.
    mic.sayAny(['ماما', 'جيم', 'جين']);

    expect(answers).toEqual(['ج']);
  });

  it('still takes the first guess when it is right', () => {
    const { mic, answers, ask } = makeVoice();
    ask();

    mic.sayAny(['سين', 'شين']);

    // Best first, so the top reading wins whenever it names anything.
    expect(answers).toEqual(['س']);
  });

  it('asks the engine not to start a session while the guide talks', () => {
    const { mic, voice, ask } = makeVoice();
    ask();

    voice.setTalking(true);

    // Android sounds its listening tone on **every** start, and the engine
    // restarts whenever a session ends — including on the silences inside the
    // guide's own line. The phone chimed like a notification several times a
    // question, over the guide's voice, while the child was still deciding
    // what to say. The microphone is kept; only the new session is deferred.
    expect(mic.quiet).toBe(true);
    expect(mic.isListening).toBe(true);

    voice.setTalking(false);
    expect(mic.quiet).toBe(false);
  });

  it('stops listening when it is torn down', () => {
    const { mic, voice, ask } = makeVoice();
    ask();

    voice.dispose();

    // A microphone left open after the child has left the mode is the one
    // failure here that is nobody's idea of acceptable.
    expect(mic.isListening).toBe(false);
  });
});

describe('ears that make no sound stay open under a standing question', () => {
  it('opens them again when something else closed them', () => {
    // The reported fault: «يجب أن أضغط على اضغط وتكلم». A question is
    // standing, the ears are shut, and nothing in the event-driven path ever
    // runs again — so the chip became the only way to be heard.
    const { voice, mic } = makeVoice();
    voice.setChoices(['س', 'ج', 'ب', 'ك']);
    voice.setPhase('waiting');
    expect(mic.isListening).toBe(true);

    // A dropped stream, a refused session: closed with nobody watching.
    mic.stop();
    expect(mic.isListening).toBe(false);

    voice.tick();

    expect(mic.isListening).toBe(true);
    voice.dispose();
  });

  it("leaves the browser's own ears asleep, because those cost a tone", () => {
    const { voice, mic } = makeVoice();
    mic.chimes = true;
    voice.setChoices(['س', 'ج', 'ب', 'ك']);
    voice.setPhase('waiting');
    mic.stop();

    // That recogniser sleeps on purpose after a stretch of silence. Reopening
    // it here would chime at a child who is thinking, once a frame.
    voice.tick();

    expect(mic.isListening).toBe(false);
    voice.dispose();
  });

  it('does not open them when no question is standing', () => {
    const { voice, mic } = makeVoice();
    voice.setChoices(['س', 'ج', 'ب', 'ك']);
    voice.setPhase('correct');
    expect(mic.isListening).toBe(false);

    voice.tick();

    expect(mic.isListening).toBe(false);
    voice.dispose();
  });
});
