import { Group, Vector3, type Camera, type Object3D } from 'three';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import { GuideCharacter, type GuideExpression } from './GuideCharacter';
import { LetterDust } from './LetterDust';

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
export class IntroShow implements Disposable {
  readonly object3D = new Group();

  private readonly guide: GuideCharacter;
  private readonly dust: LetterDust;
  private readonly logger: Logger;
  private readonly options: IntroShowOptions;

  private beats: Beat[] = [];
  private nextBeat = 0;
  private clock = 0;

  constructor(logger: Logger, options: IntroShowOptions = {}) {
    this.logger = logger.child('IntroShow');
    this.options = options;

    // The guide stands well over on the left and draws to its right, with clear
    // empty space between them: the separation is what makes it read as
    // presenting something rather than wearing it.
    this.guide = new GuideCharacter({
      center: options.guideCenter ?? new Vector3(-0.3, 0.52, 0.08),
      sparkleCount: options.guideSparkles ?? 110,
    });
    this.dust = new LetterDust({
      center: options.dustCenter ?? new Vector3(0.17, 0.46, 0),
      ...(options.dustCount !== undefined ? { count: options.dustCount } : {}),
      letterHeight: options.letterHeight ?? 0.27,
      maxWidth: options.stageWidth ?? 0.34,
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
    const spread = clamp(halfWidth * 0.42, 0.26, 0.36);

    this.guide.setCenter(new Vector3(-spread, 0.52, 0.08));
    this.dust.setCenter(new Vector3(spread * 0.55, 0.46, 0));
  }

  play(request: IntroRequest): void {
    const beats: Beat[] = [];
    let cursor = 0;

    /**
     * The mouth is driven by the show's own clock, not by the speech engine.
     * Speech is optional and its timing is unpredictable across devices; the
     * guide must look like it is talking whether or not anything is audible.
     */
    const say = (text: string, expression: GuideExpression): void => {
      const start = cursor;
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
    };

    // ---- greeting -----------------------------------------------------------
    beats.push({ at: 0, run: () => this.guide.show(0.7) });
    beats.push({ at: 0.2, run: () => this.dust.idle(1.2) });

    cursor = 0.9;
    say('مرحباً! أنا فوفو.', 'happy');

    // ---- the question -------------------------------------------------------
    cursor = 3.0;
    say('ما هذا الحرف؟', 'asking');
    beats.push({
      at: cursor + 0.4,
      run: () => {
        if (!this.dust.formText(request.letter, 1.6)) {
          this.logger.warn('letters cannot be rasterised here; the dust stays a cloud');
        }
      },
    });

    // ---- the answer ---------------------------------------------------------
    cursor = 6.4;
    say(`أحسنت! ${request.letter}… أول حرف من`, 'excited');
    beats.push({ at: cursor + 0.9, run: () => this.dust.formText(request.word, 1.5, 0.8) });

    // ---- the arrival --------------------------------------------------------
    cursor = 9.4;
    say('هيا نلتقي به!', 'excited');

    if (request.target) {
      const target = request.target;
      beats.push({ at: cursor + 0.7, run: () => this.dust.formShape(target, 1.7) });
      // Revealed while the dust still holds the silhouette, so the swap is unseen.
      beats.push({ at: cursor + 2.4, run: () => request.onReveal?.() });
      beats.push({ at: cursor + 2.6, run: () => this.dust.disperse(1.1) });
      cursor += 3.8;
    } else {
      beats.push({ at: cursor + 0.6, run: () => request.onReveal?.() });
      beats.push({ at: cursor + 0.8, run: () => this.dust.disperse(0.8) });
      cursor += 1.6;
    }

    const farewell = 'كلّمه الآن… جرّب أن تقول: اجلس!';
    say(farewell, 'happy');
    beats.push({ at: cursor + 0.1, run: () => request.onFinished?.() });
    // The guide is a host, not furniture: once the animal is there and the
    // child has been handed over to it, staying would leave a face parked in
    // the corner of every frame for the rest of the session.
    beats.push({ at: cursor + lineDuration(farewell) + 0.5, run: () => this.guide.hide(0.9) });

    this.beats = beats;
    this.nextBeat = 0;
    this.clock = 0;
    this.logger.info('intro started', { beats: beats.length, seconds: cursor.toFixed(1) });
  }

  stop(): void {
    this.beats = [];
    this.nextBeat = 0;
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
function lineDuration(text: string): number {
  return Math.min(3.4, Math.max(1.3, text.length * 0.085));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
