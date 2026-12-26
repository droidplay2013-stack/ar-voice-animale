import { type Disposable, DisposableStore } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import { SpeechErrorCode, type SpeechRecognizer } from '@/voice/SpeechRecognizer';
import { normalizeSpoken } from '@/voice/spokenText';
import { hearLetter, type HearableLetter } from './hearLetter';
import type { QuizPhase } from './LetterQuizSession';
import { pressToTalk } from '@/voice/listeningPolicy';

/**
 * Lets the child answer the quiz out loud.
 *
 * All of the judgement about *when* to have a microphone open lives here, and
 * none of it lives in the recogniser or the session. Both of those are about
 * one thing each — turning sound into words, and running a lesson — and the
 * rule connecting them is neither.
 *
 * **It listens only while the question stands.** Three things have to be true:
 * the quiz is waiting for an answer, the guide has stopped talking, and the
 * child has not already answered. Each one is there for a reason found the hard
 * way round:
 *
 *  - *Waiting only.* A microphone open during the celebration hears the child
 *    cheering and answers the next question with it.
 *  - *Not while the guide talks.* The guide's recorded voice comes out of the
 *    same phone the microphone is on. It says the letter's name out loud —
 *    «أحسنت! هذا حرف جيم» — so a microphone left open hears the answer from the
 *    game itself and the child never gets a turn.
 */
export interface VoiceAnsweringOptions {
  /** The letters the quiz could be asking about. */
  readonly alphabet: readonly HearableLetter[];
  /** Answers the question, exactly as pressing a button would. */
  readonly onAnswer: (letter: string) => void;
  /** Heard something, understood nothing. Used to nudge, never to scold. */
  /**
   * Something was heard and no letter was found in it.
   *
   * Given the words, because they are the whole difference between «لم
   * أسمعك جيداً» said to every child and an answer to the one who said
   * «بدي مي». The caller decides whether anything is done with them.
   */
  readonly onNotUnderstood?: (said: string) => void;
  /** Everything heard, final or not — so the child can see it is listening. */
  readonly onHeard?: (transcript: string, isFinal: boolean) => void;
  readonly onListeningChanged?: (listening: boolean) => void;
  readonly onError?: (code: SpeechErrorCode) => void;
}

/**
 * How long a new question is deaf for.
 *
 * Long enough to swallow the tail of whatever was being said about the letter
 * before it, short enough that a child who answers the instant they see the
 * dust is still heard — they have to look at it first, and nobody is quicker
 * than that.
 */
const SETTLE_MS = 700;

export class VoiceAnswering implements Disposable {
  private readonly logger: Logger;
  private readonly resources = new DisposableStore();

  private phase: QuizPhase = 'idle';
  private talking = false;
  private choices: readonly string[] = [];
  /** Cleared on every new question, so one utterance answers once. */
  private answered = false;
  private blocked = false;
  /**
   * The child has asked to be heard, on the ears that charge a tone for it.
   *
   * One press, one question. Cleared when a new question appears, because the
   * press was for the question that was standing when they made it — and a
   * press that carried over would chime at them on a question they were still
   * reading. See `listeningPolicy`.
   */
  private armed = false;
  /** Whether the phrase being judged is the engine's settled answer. */
  private lastWasFinal = true;
  /** When the standing question went up, for the deaf moment after it. */
  private askedAt = 0;

  constructor(
    logger: Logger,
    private readonly recognizer: SpeechRecognizer,
    private readonly options: VoiceAnsweringOptions,
    /** Injected so the deaf moment can be exercised without waiting for it. */
    private readonly now: () => number = () => Date.now(),
  ) {
    this.logger = logger.child('VoiceAnswering');

    this.resources.add(
      this.recognizer.onResult((result) => {
        // The reading that names a letter, when one does: it is the one acted
        // on, so it is the one the child should see written down.
        const named = result.alternatives.find((reading) => this.letterIn(reading));
        this.options.onHeard?.(named ?? result.transcript, result.isFinal);
        // **Interim results count.** They used to be thrown away, on the
        // reasoning that the engine is still thinking and may revise itself.
        // That reasoning was right and the decision was wrong: Android decides
        // an utterance has ended only after a second or two of silence, so a
        // child said «جيم», waited, and the letter sat there — which reads as
        // the microphone not working at all, and they stop speaking to it.
        //
        // Acting on an interim is safe here in a way it would not be for
        // dictation, because nothing is transcribed. The only question asked of
        // the text is whether one of four letters is named in it, and a
        // revision that turns one named letter into a different named letter is
        // not something an engine does — it refines a word it was unsure of,
        // and an unsure word matched nothing to begin with.
        this.consider(result.alternatives, result.isFinal, result.transcript);
      }),
    );

    this.resources.add(
      this.recognizer.onError((error) => {
        // A refused microphone is final, and so is a language the device has no
        // pack for — which on a phone set up in Arabic is every English
        // session. The buttons are still there, the game is unaffected, and
        // asking again only produces the same answer.
        if (
          error.code === SpeechErrorCode.PermissionDenied ||
          error.code === SpeechErrorCode.NotSupported
        ) {
          this.blocked = true;
          this.logger.info('cannot hear this lesson; the buttons carry the mode');
        }
        this.options.onError?.(error.code);
      }),
    );

    this.resources.add(
      this.recognizer.onStateChange((listening) => this.options.onListeningChanged?.(listening)),
    );
  }

  /** True when the device can hear at all, so the UI knows whether to offer it. */
  get isAvailable(): boolean {
    return this.recognizer.isSupported && !this.blocked;
  }

  setPhase(phase: QuizPhase): void {
    this.phase = phase;
    if (phase === 'waiting') {
      this.answered = false;
      this.armed = false;
      this.askedAt = this.now();
    }
    this.sync();
  }

  /**
   * Opens the ears again after they have gone quiet, if the question they
   * would answer is still standing.
   *
   * The child's tap on the chip. The ears now sleep after about ten seconds of
   * hearing nothing, because every session they open costs a tone that the
   * page cannot mute — so a child who is still thinking needs this, and it is
   * the only way back that does not cost a tone to offer.
   */
  listenAgain(): void {
    this.armed = true;
    this.sync();
  }

  /**
   * The answer was wrong, and the question it answered is still standing.
   *
   * **A wrong answer used to be the last thing the game heard.** `answered` is
   * latched so one utterance cannot answer twice, and only a new question
   * cleared it — but a wrong answer does not make a new question, it repeats
   * the old one. The genie said «look again» to a child it had stopped
   * listening to, on both kinds of ears.
   *
   * The press that opened chiming ears still stands: it was for this question,
   * and this is still this question. The deaf moment starts again, so the
   * settled form of the word just judged is not judged a second time.
   */
  tryAgain(): void {
    if (this.phase !== 'waiting') return;
    this.answered = false;
    this.askedAt = this.now();
    this.sync();
  }

  /**
   * Keeps the ears open for the whole of a standing question, when they are
   * free to be.
   *
   * **Why the event-driven path above is not enough.** `sync()` runs on a
   * phase, a new set of choices, or the child's tap. Anything that closes the
   * ears outside those three — a dropped stream, a refused session, a quiet
   * window that crossed a phase change — leaves them closed with nothing
   * watching, and the only way back is the chip. Which is exactly what was
   * reported: «يجب أن أضغط على اضغط وتكلم… أريد التحدث بسلاسة».
   *
   * **Only for ears that make no sound.** On the browser's recogniser this
   * would be actively wrong: that one sleeps on purpose after a stretch of
   * silence, because every session it opens costs a tone the page cannot mute,
   * and reopening it here would spend a tone a second at a child who is
   * thinking. The chip is the way back there, and it has to be. On the
   * server's ears there is no tone to spend, so a standing question simply
   * means open ears and the chip becomes a thing the child never has to find.
   */
  tick(): void {
    if (this.recognizer.chimes ?? true) return;
    if (!this.shouldListen || this.recognizer.isListening) return;
    this.logger.debug('the ears closed under a standing question; opening them again');
    this.recognizer.start();
  }

  setChoices(choices: readonly string[]): void {
    this.choices = choices;
    this.sync();
  }

  /**
   * The guide's mouth, which is also the phone's loudspeaker.
   *
   * It no longer closes the microphone — see `shouldListen` — only silences
   * what comes out of it.
   */
  setTalking(talking: boolean): void {
    this.talking = talking;
    // The microphone stays, but the engine is asked not to begin a new
    // session while the phone is speaking — Android sounds its listening tone
    // on every start, and one of those over the guide's own line is a chime
    // the child cannot explain, arriving exactly as they try to answer.
    this.recognizer.setQuiet?.(talking);
  }

  dispose(): void {
    this.recognizer.stop();
    this.resources.dispose();
  }

  /**
   * Whether the microphone should be **held**, which is not the same as
   * whether what it hears should be acted on.
   *
   * Talking is deliberately not part of this. It used to be, and it was the
   * reason answering felt intermittent: the guide speaks the question itself,
   * so the recogniser was stopped and restarted in the second before the child
   * answered — and anything said across that gap was simply lost. Starting a
   * recognition session takes long enough on a phone to swallow a whole word.
   *
   * Holding it through the line is safe because of what the guide says in this
   * phase: «ما هذا الحرف؟», and «لا، ليس هذا الحرف» after a wrong answer.
   * Neither contains a letter's *name*, so the game cannot answer itself. The
   * lines that do name the letter — the praise and the word — belong to phases
   * where this is false anyway.
   */
  private get shouldListen(): boolean {
    return (
      this.isAvailable &&
      this.phase === 'waiting' &&
      !this.answered &&
      this.choices.length > 0 &&
      // **And, on ears that chime, only when asked.** Every session those open
      // plays a tone the page cannot mute, so a question that opens them by
      // itself chimes at a child who may still be reading it. The server's ears
      // make no sound and are simply held open. See `listeningPolicy`.
      (this.armed || !pressToTalk(this.recognizer))
    );
  }

  private sync(): void {
    if (this.shouldListen) this.recognizer.start();
    else this.recognizer.stop();
  }

  private letterIn(reading: string): string | undefined {
    return hearLetter(reading, this.choices, this.options.alphabet);
  }

  /** A letter named that is not one of the four, which can only be wrong. */
  private otherLetterIn(readings: readonly string[]): string | undefined {
    const others = this.options.alphabet
      .map((entry) => entry.letter)
      .filter((letter) => !this.choices.includes(letter));
    const everything = [...this.choices, ...others];
    for (const reading of readings) {
      // Against the whole alphabet, so a word as close to a letter on the table
      // as to one off it stays a tie rather than becoming a «no».
      const letter = hearLetter(reading, everything, this.options.alphabet);
      if (letter && !this.choices.includes(letter)) return letter;
    }
    return undefined;
  }

  private consider(readings: readonly string[], isFinal: boolean, transcript: string): void {
    if (!this.shouldListen) return;
    // Held open through the guide's line, but not *acted on* during it: what
    // the microphone picks up while the phone is talking is the phone.
    if (this.talking) return;

    // And deaf for a moment after a new question appears.
    //
    // The recogniser settles an utterance a second or two after the speaking
    // stops, so a word said while the *previous* letter was still on the table
    // — a child naming it to themselves, or reading it out — arrives after the
    // next question has been asked and answers it instantly. From outside that
    // looks like the quiz racing ahead on its own, which is exactly what it
    // was reported as.
    if (this.now() - this.askedAt < SETTLE_MS) return;
    this.lastWasFinal = isFinal;

    // A single character mid-utterance is almost always the start of a longer
    // word. Acting on it answers «سين» the moment the child says «س», which is
    // right — and answers «س» the moment they begin «سمكة», which is not. One
    // letter has to be the whole of what they said.
    if (!isFinal && normalizeSpoken(transcript).replace(/ /g, '').length <= 1) return;

    // Every reading the engine offered, best first, and the first that names
    // one of the four wins. The question is closed, so there is no risk in
    // looking past the top guess — and the top guess is often an ordinary
    // word that answers nothing while the second is the letter.
    let letter: string | undefined;
    for (const reading of readings) {
      letter = this.letterIn(reading);
      if (letter) break;
    }
    // **Another letter is a wrong answer, not a failure to hear.** The search
    // above looks only at the four on the table, so a child who said «راء»
    // perfectly clearly was treated as unheard. Only once settled: half of a
    // right answer can look like a different letter.
    if (!letter && isFinal) letter = this.otherLetterIn(readings);
    if (!letter) {
      // Only a *settled* phrase counts as a failure to understand. An interim
      // with no letter in it is the engine halfway through the word.
      if (!this.lastWasFinal) return;
      // Nothing recognisable. The guide nudges and the microphone stays open;
      // being told "I did not catch that" and getting another go is what a
      // patient adult does, and it is the only response that keeps a child
      // talking.
      this.logger.debug(`heard "${transcript}" and found no letter in it`);
      this.options.onNotUnderstood?.(transcript);
      return;
    }

    // Latched before the answer, not after. Answering changes the phase, which
    // calls back into here, and a second utterance arriving in that window
    // would answer the next question with the previous one's sound.
    this.answered = true;
    this.recognizer.stop();
    this.logger.info(`heard "${transcript}" as ${letter}`);
    this.options.onAnswer(letter);
  }
}
