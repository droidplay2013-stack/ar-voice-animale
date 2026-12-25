import { Group, Vector3, type Camera } from 'three';
import type { Disposable } from '@/core/Disposable';
import { DisposableStore } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';

import { GlyphGem } from '@/fx/GlyphGem';
import { WordFigure, type FigureMotion } from '@/fx/WordFigure';
import { GlyphShadow } from '@/fx/GlyphShadow';
import { GuideCharacter } from '@/fx/GuideCharacter';
import { LetterDust } from '@/fx/LetterDust';
import { LETTER_HEIGHT, LETTER_MAX_WIDTH } from '@/fx/letterSize';
import { MoodBurst } from '@/fx/MoodBurst';

/**
 * The letter quiz: the genie draws a letter in dust and the child names it.
 *
 * One loop, two alphabets. Arabic and English differ in their letters, their
 * words and their sentences and in nothing else — so the alphabet arrives as
 * data and this class never learns which language it is teaching. Writing the
 * Arabic mode as a second copy of this would have meant maintaining every rule
 * below twice, and the rules are the whole value here.
 *
 * This is the studio's loop turned around. There, the child chooses and the
 * genie draws; here the genie draws first and the child has to *recall* what it
 * is. Recognition and recall are different skills and recall is the harder and
 * more valuable one — but only once recognition is there, which is why this is
 * a separate mode and not a replacement.
 *
 * The shape of one turn, and why each part is there:
 *
 *  1. **Dust only.** The letter forms from the nebula and stops there — no
 *     stone, no hard edges. A half-legible letter is the question; making it
 *     crisp would be giving the answer away with the question.
 *  2. **The child picks** from four letters.
 *  3. **Right**: a burst, and the stone appears — the letter finally sharp,
 *     which is the reward and the confirmation in one image.
 *  4. **Then the word**, drawn as its own picture. The letter is not the point
 *     on its own; A is for apple is.
 *
 * **A wrong answer is never punished.** No red, no buzzer, no counter. The genie
 * says "look again" and the dust redraws a little brighter. A child who is
 * afraid of the buttons stops pressing them, and a child who stops pressing
 * learns nothing at all.
 */

export type QuizPhase = 'idle' | 'asking' | 'waiting' | 'correct' | 'word' | 'ready';

/** One letter to teach: what it looks like, what it is called, what it begins. */
export interface QuizLetter {
  /** What is drawn in dust and what the child picks. */
  readonly letter: string;
  /** What the letter is *called*, which is what the guide says. */
  readonly name: string;
  readonly word: string;
  /** The word as a picture, shown as a solid figure once the child has answered. */
  readonly emoji: string;
  /**
   * How the figure moves.
   *
   * A rabbit hops, a duck waddles, a fish swims. Objects stay still — a house
   * that bounces is a cartoon, and the mode is teaching what a house *is*.
   */
  readonly motion?: FigureMotion;
}

/** What the guide says. `{name}` and `{word}` are filled per letter. */
export interface QuizLines {
  readonly welcome: string;
  readonly ask: string;
  readonly correct: string;
  readonly again: string;
  readonly word: string;
}

/** An alphabet plus the sentences that go with it. */
export interface QuizAlphabet {
  readonly letters: readonly QuizLetter[];
  readonly lines: QuizLines;
}

export interface QuizSessionOptions {
  readonly onLine?: (line: string) => void;
  /**
   * Says the line aloud, calling back when the sound starts and ends.
   *
   * When this is given the guide's mouth is driven by the audio rather than by
   * an estimate from the line's length. The two drift apart badly on a recorded
   * clip, and a mouth still moving after the voice has stopped is more
   * unsettling than a mouth that never moved at all.
   */
  readonly speak?: (line: string, callbacks: { onStart(): void; onEnd(): void }) => void;
  readonly onChoices?: (choices: readonly string[]) => void;
  readonly onPhase?: (phase: QuizPhase) => void;
  readonly onCorrect?: () => void;
  /**
   * The child named the wrong letter and the same question is still standing.
   *
   * No phase changes on a wrong answer, so without this nobody listening for
   * phases can tell that another answer is wanted.
   */
  readonly onWrong?: () => void;
}

/** How many letters to put in front of the child. */
const CHOICES = 4;

/** Seconds the won letter takes to open out of the dust. */
const ARRIVE_SECONDS = 1;

/** How fast it steps aside for its picture, per second. */
const STEP_ASIDE = 3.5;

/** Seconds the correct letter is admired before the word arrives. */
const CELEBRATE_SECONDS = 2.6;

/** Seconds the word is shown before the next question. */
const WORD_SECONDS = 4.2;

/** Seconds the dust takes to form a shape. */
const FORM_SECONDS = 1.5;
/**
 * How long a spoken line is given to report that it ended.
 *
 * Longer than the longest recording by a wide margin: this is not a pacing
 * figure, it is the last resort for a callback that never arrives. Anything
 * tight enough to be felt would cut a line that was merely long.
 */
const LINE_PATIENCE_SECONDS = 8;

/**
 * How far apart the letter and the picture stand once both are up, in metres.
 *
 * Wide enough that a letter at full width and a picture at full width do not
 * touch — including while the letter is swollen by a shout, which is the widest
 * it ever gets. They overlapped at half this, and a rabbit growing out of a ك
 * teaches neither.
 */
const PAIR_GAP = 0.34;
/** Where the letter sits within that pair: left of centre, reading first. */
const LETTER_SHARE = 0.42;

/** Level with the dust, the way the studio stands its genie. */
const HOVER_HEIGHT = 0.13;

/**
 * What pops around the genie when the child gets one right.
 *
 * Only shapes that survive being tinted. The marks are drawn in a flat colour,
 * which a star or a sparkle takes happily — they are silhouettes already — but
 * which turns a multicoloured emoji like 🎉 or 👏 into an unreadable blob. That
 * was visible in the first capture and is the reason this list is shorter than
 * the party's.
 */
const CHEERS: readonly string[] = ['⭐', '✨', '💫', '🌟'];

export class LetterQuizSession implements Disposable {
  readonly object3D: Group = new Group();

  private readonly resources = new DisposableStore();
  private readonly logger: Logger;
  private readonly guide: GuideCharacter;
  private readonly dust: LetterDust;
  private readonly gem: GlyphGem;
  private readonly gemShadow: GlyphShadow;
  /** The word, as a solid figure in its own colours. */
  private readonly picture: WordFigure;
  private readonly cheers: MoodBurst;

  /** The width `layout` was last given, so a dial can re-lay without one. */
  private lastHalfWidth = 0.46;
  /** The panel's height and spread, 1 being the composition as designed. */
  private heightScale = 1;
  private spreadScale = 1;
  private readonly guideCentre = new Vector3();
  private readonly dustCentre = new Vector3();
  /** Reused for the letter's shadow, which follows it from side to side. */
  private readonly shade = new Vector3();
  /** Where the letter is walking to. */
  private readonly gemPlace = new Vector3();

  private phase: QuizPhase = 'idle';
  /** Set once the word is up, cleared when the child moves on. */
  private waitingForNext = false;
  private timer = 0;
  private asked: QuizLetter | undefined;
  private choices: readonly string[] = [];
  /** Already asked this session, so the same letter does not come round twice. */
  private readonly seen = new Set<string>();
  private answered = 0;
  private lastLine = '';
  /** What to do when the line being spoken ends, if anything waits on it. */
  private waitingOn: (() => void) | undefined;
  /** How long it has waited, so a lost callback cannot stop the mode dead. */
  private waitedFor = 0;

  constructor(
    logger: Logger,
    private readonly alphabet: QuizAlphabet,
    private readonly options: QuizSessionOptions = {},
    private readonly random: () => number = Math.random,
  ) {
    this.logger = logger.child('LetterQuiz');

    this.guide = this.resources.add(new GuideCharacter({ radius: 0.035 }));
    this.dust = this.resources.add(
      new LetterDust({
        idleRadius: 0.15,
        letterHeight: LETTER_HEIGHT,
        maxWidth: LETTER_MAX_WIDTH,
        grainSize: 2.9,
      }),
    );
    this.dust.setSurfaceHeight(0);
    this.gem = this.resources.add(new GlyphGem());
    this.gemShadow = this.resources.add(new GlyphShadow());
    this.picture = this.resources.add(new WordFigure({ height: 0.21 }));
    this.cheers = this.resources.add(new MoodBurst(CHEERS));
    this.guide.object3D.add(this.cheers.object3D);

    this.object3D.add(
      this.guide.object3D,
      this.dust.object3D,
      this.gem.object3D,
      this.gemShadow.object3D,
      this.picture.object3D,
    );
    this.layout(0.46);
  }

  /** Whether the guide's mouth is moving right now. */
  get isTalking(): boolean {
    return this.guide.isTalking;
  }

  get currentPhase(): QuizPhase {
    return this.phase;
  }

  get currentChoices(): readonly string[] {
    return this.choices;
  }

  /** What is being asked right now, for tests and for the HUD. */
  get currentLetter(): QuizLetter | undefined {
    return this.asked;
  }

  /**
   * The child wants the next letter.
   *
   * Ignored outside the two phases that have a reward on the table, so a stray
   * tap during a question cannot skip it.
   */
  next(): void {
    if (this.phase !== 'ready' && this.phase !== 'word') return;
    this.waitingForNext = false;
    this.ask();
  }

  start(): void {
    this.guide.show(0.9);
    this.dust.idle(1.6);
    // **The greeting is heard, not thrown away.**
    //
    // `speak` cancels whatever is playing before it starts the next line —
    // it has to, or two clips talk over each other — so greeting the child
    // and asking in the same breath killed the greeting before one word of it
    // reached them. The genie appeared, mouthed a sentence, and said nothing.
    // Reported twice, the second time as «لا زال المساعد صامت في احزر الحرف»,
    // and no amount of recording could have fixed it: the clip was there and
    // played for about a millisecond.
    //
    // The question waits for the greeting to end. Which also puts the mode in
    // the right order for a four-year-old — who is talking, then what is being
    // asked — instead of both at once.
    this.sayThen(this.alphabet.lines.welcome, () => this.ask());
  }

  /**
   * The child has answered.
   *
   * Ignored unless it is actually their turn, so an impatient double tap cannot
   * answer the next question before it has been asked.
   */
  answer(letter: string): void {
    if (this.phase !== 'waiting' || !this.asked) return;

    if (letter !== this.asked.letter) {
      // Never punished, and never a dead end: the dust redraws so the child has
      // something new to look at rather than the same picture they just failed.
      this.guide.setExpression('thinking');
      this.say(this.alphabet.lines.again);
      // Shaken first, then redrawn. The shudder is the answer to what the
      // child just did; the redraw is the next invitation, and running them in
      // the other order makes the shake look like part of the new question.
      this.dust.shake();
      this.dust.formText(this.asked.letter, FORM_SECONDS * 0.7);
      this.options.onWrong?.();
      return;
    }

    this.answered++;
    this.setPhase('correct');
    this.options.onChoices?.([]);
    this.guide.setExpression('excited');
    this.options.onCorrect?.();
    for (let i = 0; i < 5; i++) this.cheers.pop(1);
    // Named, not drawn: a child learning ج is learning to call it "جيم", and a
    // guide that reads the shape back is naming the picture rather than the
    // letter — the one thing the mode exists to teach.
    this.say(this.alphabet.lines.correct.replace('{name}', this.asked.name));

    // The stone now, and only now: the crisp letter is the reward for having
    // named it, so showing it any earlier would be answering the question.
    if (this.gem.cut(this.asked.letter)) this.gemShadow.cut(this.gem.raster);
    this.gem.setJewel(this.answered);
    this.gem.show(ARRIVE_SECONDS);
    this.gemShadow.show(ARRIVE_SECONDS);
    this.timer = CELEBRATE_SECONDS;
  }

  setPixelRatio(ratio: number): void {
    this.dust.setPixelRatio(ratio);
  }

  /**
   * How much light the letter throws into the air, 1 being the built-in amount.
   *
   * The only tuning dial this mode has, and the only one it needs: every size
   * in the quiz is fixed by design, but how much glow a room can take is a
   * property of the room. See `GlyphGem.setGlow`.
   */
  setGemGlow(amount: number): void {
    this.gem.setGlow(amount);
  }

  /**
   * Every size the panel offers, applied live.
   *
   * **The quiz had one dial out of twelve, and it was not for want of parts.**
   * It owns the same guide, the same dust and the same gem the drawing studio
   * does, and the studio's `setTuning` reaches all three — so nine of the
   * panel's rows moved something in «ارسم لي» and nothing at all in either
   * letter quiz. Which is where the sizes most need judging: the quiz is the
   * mode a child spends the longest in. Reported as «في قائمة الأحجام أغلبها لا
   * يعمل».
   *
   * The same shape as `DrawingSession.setTuning`, deliberately: one panel, one
   * contract, and a row that works in one mode is a row that works in the other.
   * The three it leaves alone — the party's two and the dog — belong to objects
   * this mode does not have.
   */
  setTuning(tuning: {
    guide?: number;
    particles?: number;
    letters?: number;
    nebula?: number;
    guideHeight?: number;
    spread?: number;
    gemGlass?: number;
    gemGlow?: number;
  }): void {
    if (tuning.guide !== undefined) this.guide.setScale(tuning.guide);
    if (tuning.particles !== undefined) this.dust.setGrainScale(tuning.particles);
    if (tuning.letters !== undefined) {
      // **Both letters, because the child sees two.** The dust's letter is the
      // one being asked about; the stone is the one they keep looking at for the
      // rest of the round. A dial that moved only the first read as a dial that
      // did nothing, because the stone is the letter they called too big.
      this.dust.setLetterScale(tuning.letters);
      this.gem.setHeightScale(tuning.letters);
      this.gemShadow.setHeightScale(tuning.letters);
    }
    if (tuning.nebula !== undefined) this.dust.setNebulaScale(tuning.nebula);
    if (tuning.gemGlass !== undefined) this.gem.setTransparency(tuning.gemGlass);
    if (tuning.gemGlow !== undefined) this.gem.setGlow(tuning.gemGlow);

    // Height and spread move things rather than resize them, so the layout is
    // redone. Re-laid at the width it was last given — holding that is what
    // lets a dial be turned between questions without the pair jumping to a
    // default half-width nobody chose.
    const moved =
      (tuning.guideHeight !== undefined && tuning.guideHeight !== this.heightScale) ||
      (tuning.spread !== undefined && tuning.spread !== this.spreadScale);
    if (tuning.guideHeight !== undefined) this.heightScale = tuning.guideHeight;
    if (tuning.spread !== undefined) this.spreadScale = tuning.spread;
    if (moved) this.layout(this.lastHalfWidth);
  }

  setRoomLight(intensity: number): void {
    // Everything the child can see, not only the genie. The stone is the
    // brightest thing on the screen and was the one object ignoring the room
    // it is supposed to be standing in.
    this.guide.setRoomLight(intensity);
    this.gem.setRoomLight(intensity);
    this.picture.setRoomLight(intensity);
  }

  /**
   * How loudly the child is cheering, 0 to 1: the shape swells with it.
   *
   * Ignored unless there is a stone on the table — which here means *after* the
   * answer, never during the question. Letting a child inflate the question
   * would hand them a way to make a half-legible letter unmissable, and the
   * half-legibility **is** the question.
   */
  setExcitement(level: number): void {
    this.gem.setExcitement(this.gem.isShowing ? level : 0);
  }

  /**
   * The child is blowing at the phone, 0 to 1.
   *
   * Unlike the shout and the clap this works during the *question* as well.
   * Blowing the dust about does not reveal the letter — it hides it, if
   * anything — so there is nothing here to protect, and a child discovering
   * they can blow the question around is a child who has discovered the dust
   * is real.
   */
  setBreath(strength: number): void {
    this.dust.gust(strength);
    // **And the genie, which is the part a child can actually see.**
    //
    // The dust alone was not enough: after a correct answer it is a small
    // cloud orbiting behind a bright solid letter, so the one effect that is
    // pure physics read as the one effect that did nothing. A character
    // leaning away from the breath cannot be missed.
    this.guide.setWind(strength);
    // **And the letter tips over.** Even with the genie leaning, a breath and
    // a whistle were two sustained holds with nothing between them that
    // touched the thing the child is actually looking at. The whistle dances
    // the letter, this tips it, so neither reads as the other.
    this.gem.lean(this.gem.isShowing ? strength : 0);
  }

  /** A whistle: the letter dances and changes colour while it lasts. */
  setWhistle(strength: number): void {
    this.gem.dance(this.gem.isShowing ? strength : 0);
  }

  /** How far a breath is tipping the reward over, 0 to 1. */
  get shapeLean(): number {
    return this.gem.shapeLean;
  }

  /** How much the reward is dancing to a whistle, for tests and the panel. */
  get shapeDance(): number {
    return this.gem.danceAmount;
  }

  /** The tongue, clicked twice: the answered letter turns once, showing it has a back. */
  twirl(): void {
    if (!this.gem.isShowing) return;
    this.gem.twirl();
    this.guide.setExpression('excited');
  }

  /** How far through its turn the reward is, for tests and the tuning panel. */
  get shapeSpin(): number {
    return this.gem.spinProgress;
  }

  /** A clap: the answered letter hops. Same rule — only once it is there. */
  celebrate(strength = 1): void {
    if (!this.gem.isShowing) return;
    this.gem.jump(strength);
    this.guide.setExpression('excited');
  }

  /** How swollen and how high the reward is, for tests and the tuning panel. */
  get shapeSwell(): number {
    return this.gem.swell;
  }

  get shapeLift(): number {
    return this.gem.liftHeight;
  }

  /** Repeats everything for a HUD that has only just appeared. */
  republish(): void {
    if (this.lastLine) this.options.onLine?.(this.lastLine);
    if (this.phase === 'waiting') this.options.onChoices?.(this.choices);
  }

  layout(halfWidth: number): void {
    this.lastHalfWidth = halfWidth;
    const spread = Math.min(Math.max(halfWidth * 0.48, 0.19), 0.26) * this.spreadScale;
    const height = HOVER_HEIGHT * this.heightScale;
    this.guide.setCenter(this.guideCentre.set(-spread, height, 0.02));
    this.dust.setCenter(this.dustCentre.set(spread * 0.55, height, 0));
    this.gem.object3D.position.copy(this.dustCentre);
    this.gemPlace.copy(this.dustCentre);
    this.gemShadow.placeUnder(this.dustCentre);
    this.picture.object3D.position.copy(this.dustCentre);
    if (this.phase === 'word' || this.phase === 'ready') {
      this.partThePair();
      // The room changed size, so everything is simply where it belongs.
      this.gem.object3D.position.copy(this.gemPlace);
    }
  }

  update(delta: number, camera?: Camera): void {
    // The lost-callback watchdog. See `sayThen`.
    if (this.waitingOn) {
      this.waitedFor += delta;
      if (this.waitedFor > LINE_PATIENCE_SECONDS) {
        this.logger.warn('a spoken line never reported its end; going on without it');
        this.waitingOn();
      }
    }

    this.guide.update(delta, camera);
    this.dust.update(delta);
    this.gem.update(delta);
    this.gem.object3D.position.lerp(this.gemPlace, 1 - Math.exp(-STEP_ASIDE * delta));
    this.gemShadow.placeUnder(this.shade.copy(this.gem.object3D.position).setX(this.gem.object3D.position.x + this.gem.sway));
    this.gemShadow.followGem(this.gem.liftHeight, this.gem.swell, this.gem.solidity);
    this.gemShadow.update(delta);
    // After the letter, so a clap lifts both in the same frame.
    this.picture.moveWith(this.gem.motion);
    this.picture.update(delta, camera);
    this.cheers.update(delta);

    if (this.timer <= 0) return;
    this.timer -= delta;
    if (this.timer > 0) return;
    // **The pause is a floor, not a cue.**
    //
    // These beats used to fire on the clock alone, and the next beat says the
    // next line — so «أحسنت! هذا حرف كاف», which runs about three seconds, was
    // cut at 2.6 by the word that follows it. Asked for directly: «دع المساعد
    // يكمل الجمل التي يقولها». The timer is left expired and re-checked next
    // frame, so the beat lands the moment he stops rather than a frame later.
    if (this.waitingOn) {
      this.timer = Number.EPSILON;
      return;
    }

    if (this.phase === 'correct') {
      this.showWord();
      return;
    }
    if (this.phase === 'word' && this.waitingForNext) {
      // The word has been said and the reward is on the table. Nothing else
      // happens until the child asks for it: this is the only stretch of the
      // game where they can play with what they earned, and a timer would end
      // it just as they worked out what the two buttons do.
      this.setPhase('ready');
    }
  }

  dispose(): void {
    this.resources.dispose();
    this.object3D.removeFromParent();
  }

  /**
   * Sets the letter and the picture side by side.
   *
   * Separate from `layout` because it is a *phase*, not a size: for most of the
   * round there is only a letter, and it belongs where the dust was.
   */
  private partThePair(): void {
    const letterX = this.dustCentre.x - PAIR_GAP * LETTER_SHARE;
    // Walked to, in `update`: it used to be there from one frame to the next.
    this.gemPlace.set(letterX, this.dustCentre.y, this.dustCentre.z);
    this.picture.object3D.position.set(
      this.dustCentre.x + PAIR_GAP * (1 - LETTER_SHARE),
      this.dustCentre.y,
      this.dustCentre.z,
    );
    // The dust goes round the picture, which is the thing being introduced.
    this.dust.setCenter(this.picture.object3D.position);
  }

  /** Draws a new letter in dust and offers four answers. */
  private ask(): void {
    // Back to one thing in the middle: the letter appears where the dust is.
    this.gem.object3D.position.copy(this.dustCentre);
    this.gemPlace.copy(this.dustCentre);
    this.gemShadow.placeUnder(this.dustCentre);
    this.picture.object3D.position.copy(this.dustCentre);
    this.dust.setCenter(this.dustCentre);
    this.waitingForNext = false;
    const letter = this.pickLetter();
    this.asked = letter;
    this.seen.add(letter.letter);

    // Whatever the child was cheering is going away; leaving the dial up would
    // make the next reward appear already swollen.
    this.gem.setExcitement(0);
    this.gem.hide(0.4);
    this.gemShadow.hide(0.4);
    this.picture.hide();
    this.guide.setExpression('asking');
    this.say(this.alphabet.lines.ask);

    // Dust only. A crisp letter would be the question and the answer at once.
    if (!this.dust.formText(letter.letter, FORM_SECONDS)) {
      this.logger.warn(`the letter "${letter.letter}" could not be rasterised`);
    }

    this.choices = this.buildChoices(letter);
    this.setPhase('waiting');
    this.options.onChoices?.(this.choices);
  }

  /** Shows what the letter begins, as a word and as a picture. */
  private showWord(): void {
    const letter = this.asked;
    if (!letter) return;

    this.setPhase('word');
    // The stone **stays**. It used to be cleared to make room for the picture,
    // which quietly disabled the shout and the clap — both are guarded on there
    // being a letter to act on, so the buttons sat on screen doing nothing for
    // the whole time the word was up. The letter is also the thing the child
    // just earned; taking it away to show them a rabbit is a strange trade.
    this.guide.setExpression('happy');
    // The letter was revealed where the dust had been, which is what makes the
    // reveal read as the cloud hardening. Only now does it step aside, and the
    // step itself says the picture belongs with it.
    this.partThePair();
    this.say(
      this.alphabet.lines.word
        .replace('{name}', letter.name)
        .replace('{letter}', letter.letter)
        .replace('{word}', letter.word),
    );
    // **Shown, not suggested.** The dust is wonderful for a letter *forming*
    // and hopeless for a thing being *named*: a child asked "what is this?" can
    // read a cloud shaped like an E because they are matching an outline they
    // half know, but a child being told "this is an apple" and shown a cloud
    // has nothing to match it against. The word is the lesson here, so the
    // picture is drawn in full colour with a shadow under it.
    if (this.picture.cut(letter.emoji, letter.motion ?? 'still')) {
      this.picture.show();
    } else {
      // No canvas to draw on. The dust is a poorer picture but it is a picture.
      this.dust.formText(letter.emoji, FORM_SECONDS);
    }
    // The dust circles what it just introduced, rather than swirling in place
    // beside it. A cloud carrying on with its own business next to a new object
    // reads as two things sharing a table; a cloud going round it reads as one
    // thing presenting the other.
    this.dust.orbit(0.17, 0.9);
    this.timer = WORD_SECONDS;
    this.waitingForNext = true;
  }

  /**
   * Four letters: the answer and three others.
   *
   * The distractors are drawn from the whole alphabet rather than from
   * neighbours of the answer. Neighbouring letters look alike, and a quiz whose
   * wrong answers are all near-misses is a test of eyesight rather than of
   * having learned anything.
   */
  private buildChoices(answer: QuizLetter): readonly string[] {
    const pool = this.alphabet.letters.filter((entry) => entry.letter !== answer.letter);
    const picked = new Set<string>([answer.letter]);

    // Bounded, not "until we have four". A `while` on the set's size spins for
    // ever the moment the source returns the same number twice — which a seeded
    // one does by design, and a real one does often enough to matter. This bug
    // was found by a test hanging, not by a test failing.
    for (let attempt = 0; attempt < pool.length * 4 && picked.size < CHOICES; attempt++) {
      const candidate = pool[Math.floor(this.random() * pool.length)];
      if (candidate) picked.add(candidate.letter);
    }
    // Whatever the draw missed, filled in order. Four buttons is the shape of
    // the question, so it must never come back with three.
    for (const entry of pool) {
      if (picked.size >= CHOICES) break;
      picked.add(entry.letter);
    }
    return this.shuffle([...picked]);
  }

  /** Prefers letters not yet asked, so a session moves through the alphabet. */
  private pickLetter(): QuizLetter {
    const unseen = this.alphabet.letters.filter((entry) => !this.seen.has(entry.letter));
    if (unseen.length > 0) {
      return unseen[Math.floor(this.random() * unseen.length)] ?? (unseen[0] as QuizLetter);
    }

    // Every letter has been asked, so the round starts over rather than the
    // mode running out. The set is cleared instead of simply falling back to
    // picking at random from everything: random includes the letter still on
    // the table, and a child who answers ق and is immediately asked ق again
    // reads that as the game being broken, not as chance.
    this.seen.clear();
    const fresh = this.alphabet.letters.filter((entry) => entry.letter !== this.asked?.letter);
    const pool = fresh.length > 0 ? fresh : this.alphabet.letters;
    return pool[Math.floor(this.random() * pool.length)] ?? (this.alphabet.letters[0] as QuizLetter);
  }

  private shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [items[i], items[j]] = [items[j] as T, items[i] as T];
    }
    return items;
  }

  private say(line: string, onDone?: () => void): void {
    this.lastLine = line;
    this.options.onLine?.(line);

    if (!this.options.speak) {
      // No voice at all — the preview, and every test that does not care about
      // sound. The continuation still has to run, or a mode that is merely
      // mute becomes a mode that never asks anything.
      this.waitingOn = undefined;
      onDone?.();
      return;
    }
    let went = false;
    const done = (): void => {
      if (went) return;
      went = true;
      this.guide.setTalking(false);
      if (this.waitingOn === done) this.waitingOn = undefined;
      onDone?.();
    };
    // **Every line is registered, not only the ones something waits on.** The
    // timed beats below read this to find out whether the genie is still
    // speaking, and a line that did not register would be cut off by the next
    // beat exactly as before. `once` because a provider may call back on both
    // the clip and its fallback.
    this.waitingOn = done;
    this.waitedFor = 0;
    this.options.speak(line, {
      onStart: () => this.guide.setTalking(true),
      onEnd: done,
    });
  }

  /**
   * Says a line and does something once it has finished.
   *
   * The guard against a provider that never calls back lives in `update`: a
   * lost `onEnd` used to be invisible, and here it would be a dead game rather
   * than a silent line.
   */
  private sayThen(line: string, then: () => void): void {
    this.say(line, then);
  }

  private setPhase(phase: QuizPhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.options.onPhase?.(phase);
  }
}
