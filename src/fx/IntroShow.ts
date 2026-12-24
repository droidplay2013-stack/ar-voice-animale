import { Group, Vector3, type Camera, type Object3D } from 'three';
import { INTRO_LINES, introPraiseLines, letterNameOf } from '@/config/introLines';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import { GuideCharacter, type GuideExpression } from './GuideCharacter';
import { LetterDust } from './LetterDust';
import { OPENING_LETTER_HEIGHT, OPENING_MAX_WIDTH } from './letterSize';

export interface IntroLine {
  readonly text: string;
  readonly expression: GuideExpression;
}

export interface IntroShowOptions {
  readonly guideCenter?: Vector3;
  readonly dustCenter?: Vector3;
  readonly dustCount?: number;
  readonly guideSparkles?: number;
  readonly letterHeight?: number;
  /** Width the drawn text is fitted into, so a long word cannot sprawl. */
  readonly stageWidth?: number;
  /** Speaks a line and reports when it starts and stops. */
  readonly speak?: (text: string, callbacks: { onStart(): void; onEnd(): void }) => void;
  /** Shows the line as text, for children who cannot hear it or read only. */
  readonly onLine?: (line: IntroLine) => void;
}

export interface IntroRequest {
  readonly letter: string;
  readonly word: string;
  readonly target?: Object3D;
  readonly onReveal?: () => void;
  readonly onFinished?: () => void;
  /**
   * **Stop after the question and wait to be told the child answered.**
   *
   * Without it the show asks «ما هذا الحرف؟» and congratulates the child three
   * and a half seconds later whichever way, having heard nothing — a question
   * that answers itself, which teaches a child that answering is optional.
   * With it the letter hangs in the dust until `answer()` is called, and the
   * genie's reply is a reply to something.
   */
  readonly onAsked?: (letter: string) => void;
}

interface Beat {
  readonly at: number;
  readonly run: () => void;
}

/**
 * The opening: the guide greets the child, asks what the letter is, and draws
 * it in dust beside itself. The letter becomes the animal's name, and the name
 * becomes the animal.
 *
 * The guide never dissolves — it stays present the whole time, watching what it
 * draws. That is what makes it a character rather than an effect.
 *
 * Timing is a list of beats on a single clock: restartable, no pending timers to
 * leak, and testable without rendering anything.
 */
/**
 * How high the genie floats inside the show, in show units.
 *
 * Exported because the only way to know how far above a real table he ends up
 * is to add this to wherever the show itself is hung, and the code that hangs
 * it had no way to ask. It was a bare 0.52 written twice in this file, and the
 * rise it is added to was a bare 0.62 written once in `Game` — two numbers
 * nobody could see at the same time, which is how the genie came to float a
 * metre and a sixth above the floor: «فوفو يظهر عاليا جدا».
 */
export const GUIDE_LOCAL_HEIGHT = 0.52;

/** How high the letter's middle hangs inside the show, a little under his face. */
export const LETTER_LOCAL_HEIGHT = 0.46;

/** How far he reaches either side of his middle, hands and all, in show units. */
const GUIDE_REACH = 0.08;

/** How far an ordinary letter does. The widest reaches a little further. */
const LETTER_REACH = 0.09;

/**
 * How far in front of the letter he floats: a little behind it.
 *
 * He stood eight centimetres nearer to the child than the letter he was showing
 * them, and it showed: «يبدو المساعد اقرب الي من السديم والحرف … اجعل المساعد
 * بجانب السديم يعني ابعدها قليلا».
 */
const GUIDE_DEPTH = -0.04;

/**
 * And how big his face is, in show units. Smaller than the letter beside it: a
 * face bigger than everything around it looks nearer wherever it stands.
 */
const GUIDE_RADIUS = 0.05;

/**
 * How many grains this show's dust has.
 *
 * More than any other mode's, because its cloud is more than twice as wide and
 * the same handful spread over it was mostly gaps: «اجعل السديم في فقرة الكلب
 * يكون اكثر كثافة … بدون التاثير على باقي الفقرات». Doubled once more when
 * asked for again: «اجعل السديم اكثر كثافة».
 */
const DUST_COUNT = 36_000;

export class IntroShow implements Disposable {
  readonly object3D = new Group();

  private readonly guide: GuideCharacter;
  private readonly dust: LetterDust;
  private readonly logger: Logger;
  private readonly options: IntroShowOptions;

  private beats: Beat[] = [];
  private nextBeat = 0;
  private clock = 0;
  /** The rest of the show, held back until the child has answered. */
  private held: ((from: number) => Beat[]) | undefined;

  constructor(logger: Logger, options: IntroShowOptions = {}) {
    this.logger = logger.child('IntroShow');
    this.options = options;

    // The guide stands well over on the left and draws to its right, with clear
    // empty space between them: the separation is what makes it read as
    // presenting something rather than wearing it.
    this.guide = new GuideCharacter({
      center: options.guideCenter ?? new Vector3(-0.3, GUIDE_LOCAL_HEIGHT, GUIDE_DEPTH),
      radius: GUIDE_RADIUS,
      sparkleCount: options.guideSparkles ?? 110,
    });
    this.dust = new LetterDust({
      center: options.dustCenter ?? new Vector3(0.17, LETTER_LOCAL_HEIGHT, 0),
      count: options.dustCount ?? DUST_COUNT,
      letterHeight: options.letterHeight ?? OPENING_LETTER_HEIGHT,
      maxWidth: options.stageWidth ?? OPENING_MAX_WIDTH,
    });

    this.object3D.add(this.guide.object3D, this.dust.object3D);
  }

  get isPlaying(): boolean {
    return this.nextBeat < this.beats.length;
  }

  /** Where the guide stands. */
  get guideCenter(): Vector3 {
    return this.guide.object3D.position.clone();
  }

  /** Where the dust draws. */
  get stageCenter(): Vector3 {
    return this.dust.stageCenter;
  }

  setPixelRatio(ratio: number): void {
    this.dust.setPixelRatio(ratio);
  }

  /**
   * Where the real surface is, in this show's own coordinates.
   *
   * **The dust was never told, and the default was wrong by the whole rise.**
   * It clamps every grain to sit above a surface it believes is at its own
   * y = 0 — which, for a show hung half a metre above the anchor, is half a
   * metre in the air. An animal standing on the floor is entirely below that
   * line, so its silhouette was not merely misplaced: every grain of it was
   * pressed flat onto a plane at the genie's feet.
   */
  setSurfaceHeight(y: number): void {
    this.dust.setSurfaceHeight(y);
  }

  /**
   * Live sizes, each a multiple of the configured one. Development tooling:
   * these are judgements about how the show looks, and the only way to make
   * them is to move a slider while watching it.
   */
  setTuning(tuning: { guide?: number; particles?: number; letters?: number }): void {
    if (tuning.guide !== undefined) this.guide.setScale(tuning.guide);
    if (tuning.particles !== undefined) this.dust.setGrainScale(tuning.particles);
    if (tuning.letters !== undefined) this.dust.setLetterScale(tuning.letters);
  }

  /**
   * Places the guide and its stage relative to how wide the frame actually is.
   *
   * Fixed world coordinates cannot read the same on a narrow phone and a wide
   * desktop window: a position that sits near the edge of one lands in the
   * middle of the other. Everything is therefore a fraction of the visible
   * half-width, clamped so the two never drift absurdly far apart.
   */
  layout(halfWidth: number): void {
    // The guide and the stage it draws on are one group, kept together and
    // roughly centred. Pinning each to its own fraction of the frame width —
    // which is what this used to do — drives them to opposite edges as the
    // window widens and opens a hole in the middle of the composition.
    //
    // The near end is the letter quiz's own. The letter is a third smaller than
    // it was, so the two no longer need more room than that — and an upright
    // phone at a desk has no more to give.
    const spread = clamp(halfWidth * 0.42, 0.22, 0.36);

    const letterAt = spread * 0.55;

    // Moved over together until both ends are as far from the middle, because
    // he stands further out than the letter does. Hung unevenly, he was the one
    // an upright phone cut in half.
    const over = (spread + GUIDE_REACH - (letterAt + LETTER_REACH)) / 2;
    this.guide.setCenter(new Vector3(over - spread, GUIDE_LOCAL_HEIGHT, GUIDE_DEPTH));
    this.dust.setCenter(new Vector3(over + letterAt, LETTER_LOCAL_HEIGHT, 0));
  }

  play(request: IntroRequest): void {
    const beats: Beat[] = [];
    let cursor = 0;

    /**
     * The mouth is driven by the show's own clock, not by the speech engine.
     * Speech is optional and its timing is unpredictable across devices; the
     * guide must look like it is talking whether or not anything is audible.
     */
    const say = (text: string, expression: GuideExpression): number => {
      const start = cursor;
      // **The cursor follows the line.** It used to be set by hand — 0.9, then
      // 3.0 — which held only while every line was short enough to finish in
      // 2.1 seconds. The moment one was not, the beat that closes the mouth
      // landed *after* the next line's opening beat, and `update` walks this
      // list with a moving pointer: one out-of-order beat stalls every beat
      // behind it. The whole question went missing, silently.
      cursor = start + lineDuration(text) + LINE_GAP;
      beats.push({
        at: start,
        run: () => {
          this.guide.setExpression(expression);
          this.guide.setTalking(true);
          this.options.onLine?.({ text, expression });
          this.options.speak?.(text, { onStart: () => undefined, onEnd: () => undefined });
        },
      });
      beats.push({ at: start + lineDuration(text), run: () => this.guide.setTalking(false) });
      return start;
    };

    // ---- greeting -----------------------------------------------------------
    beats.push({ at: 0, run: () => this.guide.show(0.7) });
    beats.push({ at: 0.2, run: () => this.dust.idle(1.2) });

    cursor = 0.9;
    say(INTRO_LINES.greeting, 'happy');

    // ---- the question -------------------------------------------------------
    const askedAt = say(INTRO_LINES.ask, 'asking');
    beats.push({
      at: askedAt + 0.4,
      run: () => {
        if (!this.dust.formText(request.letter, 1.6)) {
          this.logger.warn('letters cannot be rasterised here; the dust stays a cloud');
        }
      },
    });

    // ---- the answer, and everything after it --------------------------------
    //
    // Built as a function rather than appended, because when the show is
    // waiting for the child this half does not belong to a time yet: it starts
    // whenever they answer. `from` is the clock it is grafted onto.
    const rest = (from: number): Beat[] => {
      const after: Beat[] = [];
      const push = (text: string, expression: GuideExpression, at: number): void => {
        after.push({
          at,
          run: () => {
            this.guide.setExpression(expression);
            this.guide.setTalking(true);
            this.options.onLine?.({ text, expression });
            this.options.speak?.(text, { onStart: () => undefined, onEnd: () => undefined });
          },
        });
        after.push({ at: at + lineDuration(text), run: () => this.guide.setTalking(false) });
      };

      // Praise, then the link — the letter quiz's own two sentences, in the
      // voice the child has already heard say them. They were one invented
      // line, «ك مثل كلب!», which read better and **had no recording**: the
      // genie mouthed the best moment of the introduction in silence.
      const praise = introPraiseLines(letterNameOf(request.letter), request.word);
      let mark = from + 0.2;
      push(praise[0] as string, 'excited', mark);

      mark = from + 2.6;
      push(praise[1] as string, 'excited', mark);
      after.push({ at: mark + 0.9, run: () => this.dust.formText(request.word, 1.5, 0.8) });

      mark = from + 5.4;
      push(INTRO_LINES.meet, 'excited', mark);

      if (request.target) {
        const target = request.target;
        after.push({ at: mark + 0.7, run: () => this.dust.formShape(target, 1.7) });
        // Revealed while the dust still holds the silhouette, so the swap is unseen.
        after.push({ at: mark + 2.4, run: () => request.onReveal?.() });
        after.push({ at: mark + 2.6, run: () => this.dust.disperse(1.1) });
        mark += 3.8;
      } else {
        after.push({ at: mark + 0.6, run: () => request.onReveal?.() });
        after.push({ at: mark + 0.8, run: () => this.dust.disperse(0.8) });
        mark += 1.6;
      }

      // **No parting instruction here.** It used to say «كلّمه الآن… جرّب أن
      // تقول: اجلس!», and then `CommandLesson` opened by teaching «اجلس» as
      // well: the same word twice, from two schedules that know nothing about
      // each other. The lesson owns everything said to the child from the
      // moment the animal is there, and this hands over to it.
      after.push({ at: mark + 0.1, run: () => request.onFinished?.() });
      // The guide is a host, not furniture: once the animal is there and the
      // child has been handed over to it, staying would leave a face parked in
      // the corner of every frame for the rest of the session.
      after.push({ at: mark + 1.4, run: () => this.guide.hide(0.9) });
      return after;
    };

    if (request.onAsked) {
      // The letter is drawn and the show stops. `answer()` starts the rest.
      const asked = request.onAsked;
      beats.push({
        at: askedAt + lineDuration(INTRO_LINES.ask) + 1.6,
        run: () => asked(request.letter),
      });
      this.held = rest;
    } else {
      beats.push(...rest(6.2));
      this.held = undefined;
    }

    // Sorted, because `update` consumes them with a moving pointer: a beat out
    // of order does not fire late, it holds up everything after it.
    //
    // This and the cursor above each prevent that on their own, so neither has
    // a test that fails without the other — remove both and the question goes
    // missing, which is how it was found. The duplication is deliberate: the
    // cursor keeps the schedule readable, and this keeps any future beat that
    // is appended out of order from silently swallowing the rest of the show.
    this.beats = beats.sort((one, other) => one.at - other.at);
    this.nextBeat = 0;
    this.clock = 0;
    this.logger.info('intro started', {
      beats: beats.length,
      waitsForAnAnswer: this.held !== undefined,
    });
  }

  /** Whether the show is holding, waiting to be told the child answered. */
  get isAsking(): boolean {
    return this.held !== undefined;
  }

  /**
   * The child named the letter. The genie rejoices and the animal arrives.
   *
   * Ignored unless the show is actually waiting for one, so a second answer —
   * a press and a spoken word arriving together, which is exactly what an
   * excited child produces — cannot start the arrival twice.
   */
  answer(): void {
    const rest = this.held;
    if (!rest) return;
    this.held = undefined;
    this.beats = [...this.beats.slice(this.nextBeat), ...rest(this.clock)].sort(
      (one, other) => one.at - other.at,
    );
    this.nextBeat = 0;
  }

  stop(): void {
    this.beats = [];
    this.nextBeat = 0;
    // Or a show stopped while it was asking would answer a question that is no
    // longer on screen the next time anything called `answer()`.
    this.held = undefined;
    this.guide.setTalking(false);
  }

  update(delta: number, camera?: Camera): void {
    if (this.nextBeat < this.beats.length) {
      this.clock += delta;
      while (this.nextBeat < this.beats.length) {
        const beat = this.beats[this.nextBeat] as Beat;
        if (beat.at > this.clock) break;
        beat.run();
        this.nextBeat += 1;
      }
    }

    this.guide.update(delta, camera);
    this.dust.update(delta);
  }

  dispose(): void {
    this.beats = [];
    this.guide.dispose();
    this.dust.dispose();
    this.object3D.removeFromParent();
  }

}

/** How long a line stays on screen and the mouth keeps moving. */
/** The breath between one line and the next. */
const LINE_GAP = 0.7;

function lineDuration(text: string): number {
  return Math.min(3.4, Math.max(1.3, text.length * 0.085));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
