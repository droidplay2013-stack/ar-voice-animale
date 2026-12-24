import { Group, Vector3, type Camera } from 'three';
import type { Disposable } from '@/core/Disposable';
import { DisposableStore } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import type { MusicPulse } from '@/audio/MusicAnalyser';
import { GuideCharacter } from '@/fx/GuideCharacter';
import { MoodBurst } from '@/fx/MoodBurst';
import { NoteSwarm } from '@/fx/NoteSwarm';
import { SonicFloor } from '@/fx/SonicFloor';
import { PARTY_LINES } from '@/config/partyLines';

/**
 * The music party: a floor of light on the ground, and the genie dancing on it.
 *
 * The scene has two moods and moves between them by itself. **Waiting**, the
 * genie asks to be given some music and sends up the odd question mark; once a
 * track is playing it **dances**, and the marks around it turn musical and pop
 * with the beat.
 *
 * Everything visual is a function of one `MusicPulse` a frame. There is no
 * animation timeline, so stopping the track does not need an ending — the whole
 * scene settles on its own and the genie goes back to asking.
 */

export type PartyMood = 'waiting' | 'dancing';

/** The marks that pop around the genie while it waits to be given music. */
const WAITING_MARKS: readonly string[] = ['🎵', '❓', '🎧'];

/** And once the music is on. Anime uses these to say a feeling at small size. */
const DANCING_MARKS: readonly string[] = ['♪', '♫', '🎶', '✨', '💫', '🎉'];

/** Beats between marks. Every beat is confetti, not a reaction. */
const BEATS_PER_MARK = 2;

/** Below this there is no music, only room noise. */
const QUIET = 0.06;

/**
 * How long the microphone may be quiet before the party has stopped, in seconds.
 *
 * A child singing breathes, and forgets the words. A track that goes quiet has
 * been stopped, and is answered at once.
 */
const LIVE_PATIENCE = 4;

/** Seconds between the idle question marks while waiting. */
const WAITING_INTERVAL = 2.6;

/**
 * Where the genie floats above the floor.
 *
 * Measured against the arena's own radius rather than chosen freely — a dancer
 * standing outside the dance floor is not dancing on it.
 */
const HOVER_HEIGHT = 0.28;

/**
 * How far out the genie wanders, as a fraction of the arena's radius.
 *
 * Well inside the edge, where the light columns stand: a performer the audience
 * loses behind the scenery is not performing.
 */
const WANDER_RADIUS = 0.42;

/** Half the arena's width at scale 1, matching SonicFloor's own extent. */
const ARENA_RADIUS = 0.9;

/**
 * How much of the stage the genie will use, as a fraction of a half-turn away
 * from the child.
 *
 * 1 would pin it to the single point furthest away; 0 would let it walk into
 * the camera. At 0.55 it has most of the far half to roam and never crosses to
 * the near side — which is the property that matters, because a face 30 cm
 * across at 40 cm away fills the entire screen and the dance floor disappears
 * behind it.
 */
const AWAY_SPREAD = 0.55;

/** Seconds a wander leg lasts. Long enough to read as a move, not a twitch. */
const LEG_SECONDS = 2.4;

/** How sharply the genie eases towards its current target, per second. */
const WANDER_CHASE = 1.6;

export class PartySession implements Disposable {
  readonly object3D: Group = new Group();

  private readonly resources = new DisposableStore();

  private readonly floor: SonicFloor;
  private readonly guide: GuideCharacter;
  private readonly marks: MoodBurst;
  private readonly notes: NoteSwarm;

  private readonly guideCentre = new Vector3();

  private mood: PartyMood = 'waiting';
  private beatsSeen = 0;
  /** True while a beat is still high, so one beat counts once. */
  private inBeat = false;
  private waitingTimer = 0;
  /** Where the genie is heading, and where it has actually got to. */
  private readonly wanderTarget = new Vector3();
  private readonly wanderAt = new Vector3();
  private legTimer = 0;
  /** Where the child is, so the genie can stay out of their face. */
  private readonly viewer = new Vector3();
  private started = false;
  /** Seconds the microphone has heard nothing, while dancing to it. */
  private quietFor = 0;
  /** What has been said while dancing to the microphone, so it is said once. */
  private readonly saidLive = new Set<PartyMood>();
  /** Whether the current mood has been said out loud yet. */
  private announced = false;
  private scale = 1;
  private guideScale = 1;

  constructor(
    _logger: Logger,
    private readonly options: { readonly onLine?: (line: string) => void } = {},
  ) {
    this.floor = this.resources.add(new SonicFloor());
    // Floor-scale, not desk-scale: the child stands at the edge of this arena.
    this.guide = this.resources.add(new GuideCharacter({
      // 20 cm across on a 1.8 m stage. Bigger and it starts to be the scene
      // rather than to be in it — the arena, the notes and the lights are all
      // meant to be visible past it. The panel can correct this per room.
      radius: 0.1,
    }));
    this.marks = this.resources.add(new MoodBurst([...WAITING_MARKS, ...DANCING_MARKS]));
    // Ten notes belong to the *stage*, not to the genie: they fill the arena
    // while it moves around inside them, which is what makes the space feel
    // occupied rather than decorated.
    this.notes = this.resources.add(new NoteSwarm());

    // The marks ride with the genie, so they are its children.
    this.guide.object3D.add(this.marks.object3D);

    this.object3D.add(this.floor.object3D, this.guide.object3D, this.notes.object3D);
    this.layout();
  }

  get currentMood(): PartyMood {
    return this.mood;
  }

  /**
   * Puts the genie where its orbit says it should be.
   *
   * Waiting, it sits still at the centre — the child has to find it and it has
   * to look like it is asking, not performing. Dancing, it travels round the
   * arena, because a singer who never leaves one spot is a singer standing
   * still: the movement is most of what says *performance*.
   */
  private layout(): void {
    this.guide.setCenter(
      this.guideCentre.set(
        this.wanderAt.x,
        HOVER_HEIGHT * this.scale + this.wanderAt.y,
        this.wanderAt.z,
      ),
    );
    this.marks.setScale(this.scale);
    this.notes.setScale(this.scale);
  }

  /**
   * Picks somewhere new on the stage to drift to.
   *
   * Random targets with an easing chase, rather than a circle: a performer on a
   * fixed orbit reads as a fairground ride, and the point of "spontaneous" is
   * that the child cannot predict where it goes next.
   *
   * **Always on the half of the stage away from the child.** Not a preference
   * and not a rejection test — an angle measured from wherever they are
   * standing, so the property holds by construction however small the arena is
   * or however close they get. The first attempt sampled the whole disc and
   * re-drew anything too near, and that fails exactly when it matters: when the
   * child is close enough that *no* point on the stage is far enough away.
   *
   * The cost of getting it wrong is the whole scene: a face 30 cm across at
   * 40 cm away fills the screen and the dance floor vanishes behind it.
   */
  private pickWanderTarget(): void {
    const reach = ARENA_RADIUS * WANDER_RADIUS * this.scale;

    // Straight away from the child, as seen from the middle of the stage. When
    // they are exactly in the middle any direction is as good as another.
    const away = Math.atan2(-this.viewer.z, -this.viewer.x);
    const angle = away + (Math.random() - 0.5) * Math.PI * AWAY_SPREAD;
    // Square-rooted so points spread evenly over the sector instead of bunching
    // near the middle, which is what a plain random radius does.
    const out = Math.sqrt(Math.random()) * reach;

    this.wanderTarget.set(
      Math.cos(angle) * out,
      (Math.random() - 0.35) * 0.14 * this.scale,
      Math.sin(angle) * out,
    );
  }

  /** Opens the party. Safe to call again. */
  start(): void {
    this.guide.show(0.9);
    this.started = true;
    // Not `announced`: opening the party has to say the invitation even though
    // the mood is already what it starts as.
    this.announced = false;
    this.setMood('waiting');
  }

  setPixelRatio(): void {
    // Nothing here is drawn in screen pixels; kept so the caller need not know.
  }

  setRoomLight(intensity: number): void {
    this.guide.setRoomLight(intensity);
    this.floor.setRoomLight(intensity);
  }

  /**
   * Two dials: the stage, and the genie on it.
   *
   * Separate on purpose. Everywhere else in this game one number scales a whole
   * scene, because the parts have a fixed relationship — a genie and the letter
   * it is drawing are a pair. Here they are not: the arena has to suit the room
   * and the genie has to be big enough to read from where the child is standing,
   * and those two answers come from different places.
   *
   * The genie's dial multiplies the stage's, so growing the arena grows the
   * dancer with it and the composition survives; the second dial is a
   * correction on top rather than a replacement.
   */
  setScale(stage: number, guide = 1): void {
    this.scale = Math.min(Math.max(stage, 0.2), 4);
    this.guideScale = Math.min(Math.max(guide, 0.2), 4);
    this.floor.setScale(this.scale);
    this.guide.setScale(this.scale * this.guideScale);
    this.layout();
  }

  /**
   * One frame of party.
   *
   * `pulse` is undefined when nothing is playing, which is a real state and not
   * an error: the genie goes back to asking, and the floor idles.
   */
  update(delta: number, pulse: MusicPulse | undefined, camera?: Camera): void {
    this.floor.update(delta, pulse);
    this.guide.update(delta, camera);
    this.marks.update(delta);
    this.notes.update(delta, pulse?.beat ?? 0, camera);
    if (!this.started) return;

    // Read into this session's own space, which is what pickWanderTarget
    // measures against — the party sits on an anchor that moves.
    if (camera) {
      camera.getWorldPosition(this.viewer);
      this.object3D.worldToLocal(this.viewer);
    }

    const live = pulse?.live === true;
    if (!live) this.saidLive.clear();
    const heard = pulse !== undefined && pulse.energy > QUIET;
    this.quietFor = heard ? 0 : this.quietFor + delta;
    const between = live && this.mood === 'dancing' && this.quietFor < LIVE_PATIENCE;
    const playing = heard || between;
    this.setMood(playing ? 'dancing' : 'waiting', live);

    if (!playing || !pulse) {
      this.idleAsk(delta);
      return;
    }

    this.guide.danceTo(pulse.beat, pulse.energy);
    // The mouth is driven by the sound itself. Energy carries the phrase and the
    // beat punches through it, so the genie mouths the melody and snaps on the
    // drum rather than flapping at a rate of its own.
    this.guide.setSinging(Math.min(pulse.energy * 1.6 + pulse.beat * 0.45, 1));

    // Somewhere new every few seconds, and sooner when the music is busy, so
    // the genie's restlessness follows the track.
    this.legTimer -= delta * (0.6 + pulse.energy * 1.4);
    if (this.legTimer <= 0) {
      this.legTimer = LEG_SECONDS;
      this.pickWanderTarget();
    }
    // Eased rather than moved: the genie drifts to where it decided to go, so
    // the target changing is never visible as a jump.
    this.wanderAt.lerp(this.wanderTarget, Math.min(delta * WANDER_CHASE, 1));
    this.layout();
    this.countBeat(pulse);
  }

  /**
   * Changes what the genie is doing, and says so once.
   *
   * Guarded on change rather than called every frame: the line is spoken aloud,
   * and re-announcing it sixty times a second would restart the recording on
   * every one of them.
   */
  private setMood(mood: PartyMood, live = false): void {
    // Guarded on *having said it*, not on the mood alone: the party opens in
    // the mood it starts in, and a plain equality check would swallow the very
    // invitation the child needs to hear.
    if (mood === this.mood && this.announced) return;
    this.mood = mood;
    this.announced = true;
    // He would otherwise talk over the child's song at every pause in it.
    const aloud = !live || !this.saidLive.has(mood);
    if (live) this.saidLive.add(mood);

    if (mood === 'dancing') {
      this.guide.setExpression('excited');
      // Shades on, and the mouth kept moving: a costume change plus a moving
      // mouth is what says "singing" at arm's length, where a face is a few
      // dozen pixels and no amount of eyebrow will carry it.
      this.guide.setSunglasses(true);
      this.marks.clear();
      this.notes.show();
      this.legTimer = 0;
      if (aloud) this.options.onLine?.(PARTY_LINES.dance);
      return;
    }

    this.guide.setExpression('asking');
    this.guide.setSunglasses(false);
    this.guide.setSinging(0);
    this.notes.hide();
    this.wanderAt.set(0, 0, 0);
    this.wanderTarget.set(0, 0, 0);
    this.marks.clear();
    this.waitingTimer = 0;
    this.layout();
    if (aloud) this.options.onLine?.(PARTY_LINES.invite);
  }

  /** A question mark every few seconds, so waiting still looks alive. */
  private idleAsk(delta: number): void {
    this.waitingTimer -= delta;
    if (this.waitingTimer > 0) return;
    this.waitingTimer = WAITING_INTERVAL;
    this.marks.pop(0.5);
  }

  /**
   * Counts beats and pops a mark every few of them.
   *
   * `beat` is a decaying **level**, not an event, so it is read as an edge.
   * Without the latch one drum hit spans several frames above the line, is
   * counted several times, and the marks turn into a continuous spray.
   */
  private countBeat(pulse: MusicPulse): void {
    const loud = pulse.beat > 0.55;
    if (loud && !this.inBeat) {
      this.beatsSeen++;
      if (this.beatsSeen % BEATS_PER_MARK === 0) this.marks.pop(pulse.bassPeak);
    }
    this.inBeat = loud;
  }

  dispose(): void {
    this.resources.dispose();
    this.object3D.removeFromParent();
  }
}
