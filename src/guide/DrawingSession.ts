import { Group, Vector3, type Camera } from 'three';
import type { Drawable } from '@/config/drawables';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import { GlyphGem } from '@/fx/GlyphGem';
import { GuideCharacter } from '@/fx/GuideCharacter';
import { GlyphShadow } from '@/fx/GlyphShadow';
import { LetterDust } from '@/fx/LetterDust';
import { LETTER_HEIGHT, LETTER_MAX_WIDTH } from '@/fx/letterSize';
import { GUIDE_LINES } from '@/config/guideLines';
import type { GuideBrain, GuideTurn } from './GuideBrain';

/**
 * What the session is doing right now.
 *
 * `waiting` is the important one: the genie has asked, and does nothing at all
 * until the child answers. There is no timer on it — a child who wants to watch
 * the nebula for a minute first is not failing at anything.
 */
/**
 * Where the session is.
 *
 * `drawing` and `holding` are both "the genie is answering a request", split
 * at the moment the shape becomes *visible*: `drawing` is the dust still
 * gathering, with nothing on the table yet, and `holding` is the shape there
 * to be played with. They have to be told apart because everything offered to
 * the child — the toys, the line naming them — belongs to the second and
 * arrives as a lie during the first.
 */
export type SessionPhase =
  | 'idle'
  | 'greeting'
  | 'waiting'
  | 'drawing'
  | 'holding'
  | 'admiring';

export interface DrawingSessionOptions {
  /** Shown as well as spoken; most devices have no Arabic voice. */
  readonly onLine?: (line: string) => void;
  /**
   * Says the line aloud, calling back when the sound actually starts and ends.
   *
   * When this is given, the guide's mouth is driven by the audio rather than by
   * an estimate from the line's length — the two drift apart badly on a
   * recorded clip, and a mouth still moving after the voice has stopped is more
   * unsettling than no mouth movement at all.
   */
  readonly speak?: (line: string, callbacks: { onStart(): void; onEnd(): void }) => void;
  /** What the child may pick from now. Empty while the genie is busy. */
  readonly onOffer?: (offer: readonly Drawable[]) => void;
  readonly onPhase?: (phase: SessionPhase) => void;
  /**
   * True while the brain is being asked, false the moment it settles.
   *
   * Separate from `onPhase` because the phases cannot express it: `drawing`
   * covers the wait *and* the dust that follows, so a screen reading phases
   * alone cannot tell a second spent on the network from a second spent on an
   * animation. Asked for as «عندما يكون الخادم مشغول باحضار الاجابة اجعله
   * يظهر على الشاشة انه يفكر».
   */
  readonly onThinking?: (thinking: boolean) => void;
}

/** Seconds per character, for how long a line stays on screen. */
const READING_TIME = 0.085;
const MIN_READING = 1.6;
const MAX_READING = 3.6;
/**
 * The studio is built at **desk scale**, in metres, and everything here is
 * measured from the surface it stands on.
 *
 * A single student desk or a dining table is 1–2 m long and 0.5–1 m deep, so
 * the whole scene has to live inside roughly half a metre to sit on one
 * convincingly. These are the numbers that make a genie look like it is
 * *standing on the child's desk* rather than hovering somewhere behind it:
 *
 *  - the genie hovers a hand's width above the surface, small enough to belong
 *  - the letter it draws forms **level with it**, side by side, as though the
 *    genie were holding it up rather than dropping it on the table
 *  - the two stand far enough apart that the letter never grows into the genie
 *
 * A placement further away scales all of this up together — see
 * `scaleForDistance` — so the same composition serves a floor.
 */
const HOVER_HEIGHT = 0.13;

/** How long the dust takes to gather, and how long the shape is held. */
const FORM_SECONDS = 1.7;
const ADMIRE_SECONDS = 3.6;

/**
 * The genie showing the child what can be done to a drawing.
 *
 * **Five buttons appeared and a caption named them, and neither shows what
 * they do.** A four-year-old reads «انفخ» as a word, not as an invitation; what
 * teaches the gesture is seeing the shape answer one. So the genie does it
 * first — a hop, a turn, and a breath across the drawing it has just finished
 * — and then stops and leaves the toys to the child.
 *
 * Cancelled by the child's own first clap, click, whistle or breath, which is
 * the whole point of it: the demonstration is an offer, and the moment it is
 * taken up it is in the way.
 */
const SHOW_OFF_SECONDS = 2.1;
const SHOW_OFF_HOP = 0.15;
const SHOW_OFF_SPIN = 0.7;
const SHOW_OFF_BLOW_FROM = 1.15;
const SHOW_OFF_BLOW_TO = 1.95;

/**
 * The genie's drawing studio: ask, listen, draw, ask again.
 *
 * Unlike the opening show — a fixed list of beats that plays once and ends —
 * this is a loop with a hole in the middle where the child goes. It cannot run
 * on its own: it asks, and then it waits, for however long that takes.
 *
 * It owns no opinion about *what* to say or draw. That is the brain's job, and
 * the brain is swappable, so this same loop serves a phrase table today and a
 * language model later without noticing the difference.
 *
 * Every timer runs off the frame clock rather than `setTimeout`, so the whole
 * thing can be driven forward in a test without waiting for real seconds — and
 * so nothing fires into a session that has already been disposed.
 */
export class DrawingSession implements Disposable {
  readonly object3D = new Group();

  private readonly guide: GuideCharacter;
  private readonly dust: LetterDust;
  /** The solid the dust condenses into: a letter of coloured glass. */
  private readonly gem: GlyphGem;
  private readonly gemShadow: GlyphShadow;
  private readonly logger: Logger;
  private phase: SessionPhase = 'idle';
  /** Counts down the current timed phase. Zero means "waiting on the child". */
  private timer = 0;
  /** Seconds into the genie's demonstration, or -1 when it is not running. */
  private showOff = -1;
  private talkingFor = 0;
  /** Set while a brain call is in flight, so a slow answer cannot be raced. */
  private pending = false;
  private offer: readonly Drawable[] = [];
  private lastLine = '';
  /** How many shapes have been drawn, for choosing the next stone. */
  private drawn = 0;
  /** Live multipliers from the calibration panel. */
  private heightScale = 1;
  private spreadScale = 1;
  private lastHalfWidth = 0.46;
  private readonly guideCentre = new Vector3();
  private readonly dustCentre = new Vector3();
  /** Reused for the letter's shadow, which follows it from side to side. */
  private readonly shade = new Vector3();
  private readonly reachTarget = new Vector3();

  constructor(
    logger: Logger,
    private readonly brain: GuideBrain,
    private readonly options: DrawingSessionOptions = {},
  ) {
    this.logger = logger.child('DrawingSession');
    // Desk scale. A genie 7 cm across standing on a table reads as a small
    // creature that belongs there; the same genie at room scale reads as a
    // balloon parked over the furniture.
    this.guide = new GuideCharacter({ radius: 0.035 });
    this.dust = new LetterDust({
      // Small enough to rest on a desk without spilling off it.
      idleRadius: 0.15,
      letterHeight: LETTER_HEIGHT,
      maxWidth: LETTER_MAX_WIDTH,
      // Grains are drawn in pixels at one metre, so a scene watched from under a
      // metre needs a fraction of the size one watched from two metres did — but
      // not so fine that a letter turns into a haze at arm's length.
      grainSize: 2.9,
    });
    // The studio's origin sits on whatever it was placed on, so zero is the
    // table top and no grain may go below it.
    this.dust.setSurfaceHeight(0);

    // The shape the child asked for, as an actual object rather than a glow.
    this.gem = new GlyphGem();
    // Its shadow is the glyph's own silhouette, not a disc: a round smudge under
    // a letter says "something is here", where the letter's own shape says
    // "*this* is here", which is the difference the eye is looking for.
    this.gemShadow = new GlyphShadow();

    this.object3D.add(
      this.guide.object3D,
      this.dust.object3D,
      this.gem.object3D,
      this.gemShadow.object3D,
    );
    this.layout(0.46);
  }

  /**
   * How loudly the child is cheering, 0 to 1.
   *
   * Ignored unless there is a shape on screen to react — cheering at an empty
   * table should do nothing, or the child learns the control is noise.
   *
   * Fed today by a button and tomorrow by the microphone, through the same
   * `audio:level` event. Nothing here knows or cares which.
   */
  setExcitement(level: number): void {
    this.gem.setExcitement(this.gem.isShowing ? level : 0);
  }

  /**
   * A clap: the shape hops.
   *
   * Same seam as the cheer — `audio:beat` today from a button, tomorrow from a
   * clap the microphone heard.
   */
  celebrate(strength = 1): void {
    this.showOff = -1;
    this.hop(strength);
  }

  private hop(strength: number): void {
    if (!this.gem.isShowing) return;
    this.gem.jump(strength);
    this.guide.setExpression('excited');
  }

  /** The tongue, clicked twice: the drawn shape turns once, showing it has a back. */
  twirl(): void {
    this.showOff = -1;
    this.spin();
  }

  private spin(): void {
    if (!this.gem.isShowing) return;
    this.gem.twirl();
    this.guide.setExpression('excited');
  }

  /** A whistle: the shape dances and changes colour while it lasts. */
  setWhistle(strength: number): void {
    this.showOff = -1;
    this.gem.dance(this.gem.isShowing ? strength : 0);
  }

  /**
   * A blow: the dust scatters while it lasts and settles when it stops.
   *
   * Allowed whatever the phase, unlike the other three. Blowing the cloud
   * about never reveals what is being drawn — if anything it hides it — so
   * there is nothing here to hold back until the shape is finished.
   */
  setBreath(strength: number): void {
    this.showOff = -1;
    this.gust(strength);
  }

  private gust(strength: number): void {
    this.dust.gust(strength);
    // The same gesture as the quiz's, so it means the same thing in both.
    this.guide.setWind(strength);
    // **And the letter itself tips over.** The dust and the genie were already
    // leaning, and the child is looking at neither: with nothing happening to
    // the shape, a breath and a whistle read as the same sustained gesture.
    // The whistle dances it, this tips it, so neither can be taken
    // for the other.
    this.gem.lean(this.gem.isShowing ? strength : 0);
  }

  /** How much the shape is dancing to a whistle, for tests and the panel. */
  get shapeDance(): number {
    return this.gem.danceAmount;
  }

  /** How far through its turn the shape is, for tests and the panel. */
  get shapeSpin(): number {
    return this.gem.spinProgress;
  }

  /** How swollen the drawn shape is, for tests and for the tuning panel. */
  get shapeSwell(): number {
    return this.gem.swell;
  }

  /** How far a breath is tipping the drawn shape over, 0 to 1. */
  get shapeLean(): number {
    return this.gem.shapeLean;
  }

  /** Whether the genie's hands are held out rather than resting beside it. */
  get guideReaching(): boolean {
    return this.guide.isReaching;
  }

  /** How far the drawn shape is off the surface right now. */
  get shapeLift(): number {
    return this.gem.liftHeight;
  }

  /** How hard a breath is blowing the genie about right now. */
  get guideWind(): number {
    return this.guide.windLean;
  }

  /** Whether the genie is still demonstrating on its own drawing. */
  get isShowingOff(): boolean {
    return this.showOff >= 0;
  }

  /** Whether the genie's mouth is moving right now. */
  get isTalking(): boolean {
    return this.guide.isTalking;
  }

  get currentPhase(): SessionPhase {
    return this.phase;
  }

  /** What the child may choose from right now. */
  get currentOffer(): readonly Drawable[] {
    return this.offer;
  }

  /** Opens the conversation. Safe to call again; it starts over. */
  start(): void {
    this.guide.show(0.9);
    this.dust.idle(1.8);
    this.setPhase('greeting');
    void this.take(() => this.brain.greet());
  }

  /**
   * The child has chosen.
   *
   * Ignored unless the genie is actually waiting, so an impatient double tap
   * cannot start two drawings on top of each other.
   */
  choose(drawable: Drawable): void {
    if (this.phase !== 'waiting' || this.pending) return;
    this.setPhase('drawing');
    // Nothing to choose from while it draws: leaving the buttons live invites
    // the child to interrupt the very thing they just asked for.
    this.options.onOffer?.([]);
    void this.take(() => this.brain.respondTo(drawable));
  }

  /**
   * Answers a request the genie heard and cannot draw.
   *
   * Its own line, and never «لم أسمعك». A child who asked for a horse was
   * heard perfectly — the table has no horse in it — and telling them to say
   * it again sends them round the same loop until they stop asking. This says
   * so and points at what is on the buttons.
   */
  declineAloud(): void {
    if (this.phase !== 'waiting' || this.pending) return;
    const lines = GUIDE_LINES.cannotDraw;
    this.say(lines[Math.floor(Math.random() * lines.length)] as string);
    // The offer is restated rather than left: the line just told the child to
    // choose from below, so below had better still be there.
    this.options.onOffer?.(this.offer);
  }

  setPixelRatio(ratio: number): void {
    this.dust.setPixelRatio(ratio);
  }

  /** Matches everything the studio emits to the light in the child's room. */
  setRoomLight(intensity: number): void {
    this.guide.setRoomLight(intensity);
    this.gem.setRoomLight(intensity);
  }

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

    // Height and spread change where things are, not how big they are, so the
    // layout has to be redone rather than scaled.
    const moved =
      (tuning.guideHeight !== undefined && tuning.guideHeight !== this.heightScale) ||
      (tuning.spread !== undefined && tuning.spread !== this.spreadScale);
    if (tuning.guideHeight !== undefined) this.heightScale = tuning.guideHeight;
    if (tuning.spread !== undefined) this.spreadScale = tuning.spread;
    if (moved) this.layout(this.lastHalfWidth);
  }

  /**
   * Places the genie and its dust in the frame they will appear in.
   *
   * The genie stands aside and the dust takes the middle, because the dust is
   * what the child asked for. A host standing in front of the thing they just
   * made is a host in the way.
   */
  layout(halfWidth: number): void {
    this.lastHalfWidth = halfWidth;
    // Wide enough that a drawn letter, swollen by a shout, never
    // grows into the genie standing beside it, and tight enough that both still
    // sit on one small desk.
    const spread = clamp(halfWidth * 0.48, 0.19, 0.26) * this.spreadScale;
    const hover = HOVER_HEIGHT * this.heightScale;
    // The genie on the left, the letter level with it on the right.
    this.guide.setCenter(this.guideCentre.set(-spread, hover, 0.02));
    this.dust.setCenter(this.dustCentre.set(spread * 0.55, hover, 0));
    // The stone stands where the dust gathers, and its shadow falls on the
    // surface directly below it.
    this.gem.object3D.position.copy(this.dustCentre);
    this.gemShadow.placeUnder(this.dustCentre);
  }

  /**
   * One pass of the genie's demonstration. See `SHOW_OFF_SECONDS`.
   *
   * The hop and the turn are moments and the breath is a dial, which is how
   * the child's own three arrive too — so what is shown is the gesture itself
   * and not an animation that happens to look like it.
   */
  private demonstrate(delta: number): void {
    if (this.showOff < 0) return;
    const was = this.showOff;
    this.showOff += delta;
    const crossed = (mark: number): boolean => was < mark && this.showOff >= mark;

    if (crossed(SHOW_OFF_HOP)) this.hop(0.8);
    if (crossed(SHOW_OFF_SPIN)) this.spin();

    const through = (this.showOff - SHOW_OFF_BLOW_FROM) / (SHOW_OFF_BLOW_TO - SHOW_OFF_BLOW_FROM);
    if (through >= 0 && through <= 1) {
      // Up and down again rather than on and off: a breath that stops dead
      // looks like the game was switched off, and the settling is half of what
      // makes the gesture legible.
      this.gust(Math.sin(Math.PI * through) * 0.85);
    } else if (crossed(SHOW_OFF_BLOW_TO)) {
      this.gust(0);
    }

    if (this.showOff >= SHOW_OFF_SECONDS) this.showOff = -1;
  }

  update(delta: number, camera?: Camera): void {
    this.guide.update(delta, camera);
    this.dust.update(delta);

    if (this.talkingFor > 0) {
      this.talkingFor -= delta;
      if (this.talkingFor <= 0) this.guide.setTalking(false);
    }

    this.demonstrate(delta);

    this.gem.update(delta);
    // The shadow is told where the stone is *after* the stone has moved, so it
    // never lags a frame behind the thing casting it.
    this.gemShadow.placeUnder(this.shade.copy(this.dustCentre).setX(this.dustCentre.x + this.gem.sway));
    this.gemShadow.followGem(this.gem.liftHeight, this.gem.swell, this.gem.solidity);
    this.gemShadow.update(delta);

    if (this.timer > 0) {
      this.timer -= delta;
      // The stone emerges part-way through the gathering, while the dust is
      // still arriving around it.
      if (this.phase === 'drawing' && !this.gem.isShowing && this.timer < ADMIRE_SECONDS - FORM_SECONDS * 0.7) {
        this.gem.show(0.7);
        this.gemShadow.show(0.7);
        // The dust steps back so the stone can be seen: it has just finished
        // being the letter, and now it is only the sparkle around one.
        this.dust.dim(0.35, 0.7);
        // **This is the moment there is something to play with**, and the only
        // honest one: the request was accepted a few seconds ago, but until
        // this line runs the table is empty. Anything handed to the child
        // before now points at nothing.
        this.setPhase('holding');
      }
      if (this.timer <= 0) this.advance();
    }

    // While the dust gathers, the genie reaches towards it: the drawing has to
    // look like it comes *from* the genie, not merely happen nearby at the same
    // time. The dust centre is in this session's space, so it converts through
    // the session's own transform — the dust object itself sits at the origin
    // with the centre baked into its particle targets.
    // **Only while the dust is gathering.** The quiz's genie never reaches at
    // all — its hands idle beside it the whole time — and the studio's used to
    // keep reaching through the admiring, which is now indefinite: the hands
    // sat stuck out over a finished shape for as long as the child played with
    // it. They come home the moment the shape exists. The genie made it, and
    // then let go of it.
    if (this.phase === 'drawing') {
      this.reachTarget.copy(this.dustCentre);
      this.object3D.localToWorld(this.reachTarget);
      this.guide.reachTowards(this.reachTarget);
    } else {
      // Every frame it is not reaching, not once on the way out: `reaching` is
      // a latch, and the one place that used to clear it was `next()`.
      this.guide.stopReaching();
    }
  }

  dispose(): void {
    this.guide.dispose();
    this.dust.dispose();
    this.gem.dispose();
    this.gemShadow.dispose();
    this.object3D.removeFromParent();
  }

  /** Runs a brain call and applies whatever comes back. */
  private async take(call: () => Promise<GuideTurn>): Promise<void> {
    this.pending = true;
    // Announced here rather than at each call site, so a third kind of request
    // added later cannot forget to say it is waiting. Both ends fire even when
    // the brain answers from a script without touching the network: a request
    // that settles in a millisecond raises and clears the mark in the same
    // frame, and the screen is told to hide it before it ever paints.
    this.options.onThinking?.(true);
    try {
      this.apply(await call());
    } catch (error) {
      // A brain that fails must not strand the child in front of a silent
      // genie. Ask again and carry on.
      this.logger.error('the guide could not answer', error);
      this.say('اختر شيئاً وسأرسمه لك!');
      this.setPhase('waiting');
      this.options.onOffer?.(this.offer);
    } finally {
      this.pending = false;
      this.options.onThinking?.(false);
    }
  }

  private apply(turn: GuideTurn): void {
    this.guide.setExpression(turn.expression);
    this.say(turn.line);
    if (turn.offer) this.offer = turn.offer;

    if (turn.draw) {
      const drawn = this.dust.formText(turn.draw.glyph, FORM_SECONDS);
      if (!drawn) this.logger.warn(`nothing could be rasterised for "${turn.draw.id}"`);
      // The stone is cut now but shown later: the dust gathers into the shape
      // first, and only once it is holding it does the solid appear inside —
      // so the child sees the dust *become* something, never a swap.
      // Order matters: the gem packs its distance field into the raster's
      // canvas, and the shadow reads that packing. See `GlyphShadow.cut`.
      // A different stone each time, so six letters are six jewels.
      this.gem.setJewel(this.drawn++);
      if (this.gem.cut(turn.draw.glyph)) this.gemShadow.cut(this.gem.raster);
      this.setPhase('drawing');
      this.timer = ADMIRE_SECONDS;
      return;
    }

    // Nothing to draw: the genie has asked, so the floor goes to the child.
    this.setPhase('waiting');
    this.options.onOffer?.(this.offer);
  }

  /** Fires when a timed phase runs out. */
  private advance(): void {
    // `drawing` as well as `holding`: the stone is shown from the update loop
    // a beat into the timer, and a session whose frames were starved could
    // reach the end of it with the stone never having been shown.
    if (this.phase === 'drawing' || this.phase === 'holding') {
      this.setPhase('admiring');
      // The genie's turn with its own drawing, and then it waits. The
      // demonstration keeps its own clock in `demonstrate`, so no timer is
      // armed here: nothing is counting down towards sweeping the shape away.
      // `next()` is the only way on.
      this.showOff = 0;
      this.timer = 0;
      return;
    }
  }

  /**
   * The child is done with this one.
   *
   * **The session does not move on by itself.** It used to sweep the shape
   * away about three seconds after the genie finished showing it off, which
   * are the only seconds in the mode where the clap, the whistle and the
   * breath have anything to act on — a timer there takes the toys away just as
   * the child finds them. The quiz stopped doing this for the same reason, and
   * the studio was left behind: «لا تنتقل إلى الرسمة الأخرى إلا عند الضغط على
   * التالي… لتجعل فرصة للعب بالمؤثرات».
   *
   * So the shape stays until this is called. Ignored in any other phase, so a
   * press that arrives late cannot sweep a table that is already empty or cut
   * short a drawing that has only just begun.
   */
  next(): void {
    if (this.phase !== 'admiring') return;
    // Nothing is demonstrated at an empty table.
    this.showOff = -1;
    this.gust(0);
    // Whatever the child was cheering is going away; leaving the dial up
    // would make the next shape appear already swollen.
    this.gem.setExcitement(0);
    this.gem.hide(0.5);
    this.gemShadow.hide(0.5);
    this.dust.idle(1.4);
    this.guide.setExpression('asking');
    this.say('ماذا نرسم الآن؟');
    this.setPhase('waiting');
    this.options.onOffer?.(this.offer);
  }

  /**
   * Says everything again for a listener that has just arrived.
   *
   * The HUD can appear after the conversation has started — it does, every
   * time — and can be rebuilt mid-session. Neither should leave the child
   * staring at a genie with nothing to press.
   */
  republish(): void {
    if (this.lastLine) this.options.onLine?.(this.lastLine);
    // Only when it is actually the child's turn: re-offering mid-drawing would
    // put the buttons back exactly when they were deliberately taken away.
    if (this.phase === 'waiting') this.options.onOffer?.(this.offer);
  }

  private say(line: string): void {
    this.lastLine = line;
    this.options.onLine?.(line);

    if (this.options.speak) {
      // The clock belongs to the audio now. `talkingFor` stays at zero so the
      // frame loop leaves the mouth alone until `onEnd` closes it.
      this.talkingFor = 0;
      this.options.speak(line, {
        onStart: () => this.guide.setTalking(true),
        onEnd: () => this.guide.setTalking(false),
      });
      return;
    }

    this.guide.setTalking(true);
    // Driven by the frame clock, not a timer: speech engines are optional and
    // their timing is unpredictable, and a stray timeout would outlive dispose.
    this.talkingFor = clamp(line.length * READING_TIME, MIN_READING, MAX_READING);
  }

  private setPhase(phase: SessionPhase): void {
    if (this.phase === phase) return;
    this.phase = phase;
    this.options.onPhase?.(phase);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
