import { Matrix4, Vector3, type Object3D } from 'three';
import type { Disposable } from '@/core/Disposable';
import { ParticleField } from './ParticleField';
import { sampleMesh, sampleNebula,
  sampleOrbit, sampleText } from './ShapeSampler';

export interface LetterDustOptions {
  readonly count?: number;
  /** Grain colours. Several make the dust genuinely multi-coloured. */
  readonly palette?: readonly number[];
  /**
   * Point size in pixels at one metre. Scenes watched from further away need
   * larger grains simply to stay visible: a point shrinks with distance.
   */
  readonly grainSize?: number;
  /** Where shapes are drawn, in world space. */
  readonly center?: Vector3;
  /** Height of a drawn letter, in metres. */
  readonly letterHeight?: number;
  /** Width the drawn text is fitted into, so a whole word cannot sprawl. */
  readonly maxWidth?: number;
  /** Radius of the loose cloud it idles as. */
  readonly idleRadius?: number;
  readonly brightness?: number;
}

/**
 * The dust the guide draws with.
 *
 * Separate from the guide itself: the guide stays present and watching while
 * the dust beside it forms a letter, then a word, then the animal. Merging the
 * two would mean the host has to dissolve every time it shows something, which
 * is exactly what it should not do.
 */
/**
 * How far above the surface the lowest grain may sit, in metres.
 *
 * The dust rests **on** something — a desk, a floor — and a table is opaque.
 * Grains below this would be inside the furniture, and half a letter swallowed
 * by a desk is the single fastest way to break the illusion that any of this is
 * really there.
 */
const SURFACE_CLEARANCE = 0.012;

/** Radians a second the ring travels. One lap in about eight. */
const ORBIT_SPEED = 0.78;

/**
 * How far the ring is tipped out of the ground plane.
 *
 * A ring lying flat vanishes the moment a child looks along it, and one
 * standing upright hides the shape behind it half the time. Tilted, there is
 * always some of it in view and never all of it in the way.
 */
const ORBIT_TILT = 0.28;

/** How far a grain wanders at full breath, in metres. */
const GUST_DRIFT = 0.075;
/** And how far the ripple through the cloud carries it. */
const GUST_WAVE = 0.05;

/** How far the shudder swings, in metres. A shake of the head, not a tantrum. */
const SHAKE_WIDTH = 0.022;
/** Radians per second of the swing: four or five passes inside half a second. */
const SHAKE_SPEED = 42;

/** The grains every size and brightness here was chosen with. */
const ORDINARY_COUNT = 6000;

export class LetterDust implements Disposable {
  private readonly field: ParticleField;
  private readonly center: Vector3;
  private lastShape: 'idle' | 'text' | 'mesh' | 'orbit' = 'idle';
  /** Seconds of shudder left, and how long it was asked for. */
  private shakeLeft = 0;
  private shakeFor = 0;
  /** How hard the wind is blowing, 0 to 1. */
  private gusting = 0;
  /** Radians the whole cloud has turned; only the orbit uses it. */
  private spin = 0;
  private lastText: { text: string; heightScale: number } | undefined;
  private readonly letterHeight: number;
  /** Live multiplier on the drawn letter's height. 1 is the configured size. */
  private letterScale = 1;
  /** Live multiplier on the resting nebula's reach. */
  private nebulaScale = 1;
  /**
   * Height of the surface the dust stands on, in the field's own space.
   *
   * Zero is the table top, because the studio's origin is placed on it.
   */
  private surfaceY = 0;
  private readonly maxWidth: number;
  private readonly idleRadius: number;
  private readonly brightness: number;

  constructor(options: LetterDustOptions = {}) {
    this.center = options.center?.clone() ?? new Vector3(0, 0.38, 0);
    this.letterHeight = options.letterHeight ?? 0.24;
    this.maxWidth = options.maxWidth ?? 0.3;
    // Wide enough to read as a cloud the child is standing near, rather than a
    // ball floating in front of them.
    this.idleRadius = options.idleRadius ?? 0.34;
    // Additive blending sums overlapping grains, and a stroke of dust is
    // nothing but overlapping grains. Turned up any further the letter's core
    // clips to white and the colour survives only at the edges.
    this.brightness = options.brightness ?? 0.46;

    // Grain size is what decides whether this reads as dust or as molten
    // metal. A letter is ~0.27 m tall in a frame less than a metre across, so
    // an 11 px grain is a tenth of the glyph and the strokes fuse into blobs.
    // Small grains, many of them: the count costs almost nothing, while the
    // size costs fill rate — so this is both finer and cheaper than before.
    this.field = new ParticleField({
      count: options.count ?? ORDINARY_COUNT,
      size: options.grainSize ?? 4.6,
      // Warm gold twice, so the cloud still reads as one warm material with
      // colour running through it rather than as scattered confetti.
      palette: options.palette ?? [
        0xffc233, 0xffe08a, 0xff5f9e, 0x35dcf5, 0x9d6bff, 0x4ee88a, 0xffc233,
      ],
      glintShare: 0.2,
      swirl: 0.13,
    });
    // Starts as the nebula it rests in, so the first frame is already the
    // resting state rather than a ball that morphs into one.
    this.field.setShape(
      this.keepAboveSurface(
        sampleNebula(this.field.count, { radius: this.idleRadius, center: this.center }),
      ),
    );
  }

  get object3D(): Object3D {
    return this.field.object3D;
  }

  get isMorphing(): boolean {
    return this.field.isMorphing;
  }

  /**
   * Where shapes are drawn. Not the object's transform — the stage position is
   * baked into the particle targets, so this is the only way to read it.
   */
  get stageCenter(): Vector3 {
    return this.center.clone();
  }

  setPixelRatio(ratio: number): void {
    this.field.setPixelRatio(ratio);
  }

  /**
   * Fades the dust without changing its shape.
   *
   * Used when something solid takes over the shape the dust was holding: the
   * grains stay where they are and simply stop competing with it.
   */
  dim(factor: number, seconds = 0.5): void {
    this.field.fadeTo(this.brightness * factor, seconds);
  }

  /** Where the surface is, so no grain is ever drawn inside it. */
  setSurfaceHeight(y: number): void {
    this.surfaceY = y;
  }

  /**
   * Lifts any grain that would fall through the surface.
   *
   * Applied to every shape rather than to each sampler, because the samplers
   * know nothing about tables: `sampleNebula` scatters a ball, `sampleText`
   * scatters a slab, and either one placed a hand's width above a desk will put
   * some of itself inside the desk.
   */
  private keepAboveSurface(points: Float32Array): Float32Array {
    const floor = this.surfaceY + SURFACE_CLEARANCE;
    for (let i = 1; i < points.length; i += 3) {
      if ((points[i] as number) < floor) points[i] = floor;
    }
    return points;
  }

  /**
   * Rewrites world-space points as points in this field's own space.
   *
   * The field's transform is reset to the one the shaped states actually use
   * before the matrix is read: `update` parks it at its parent's origin for
   * every shape except `orbit`, which moves and tilts it. Reading the matrix
   * mid-orbit would convert into a pose that is about to be undone, putting
   * the silhouette somewhere nobody asked for.
   */
  private intoFieldSpace(points: Float32Array): Float32Array {
    const object = this.field.object3D;
    object.position.set(0, 0, 0);
    object.rotation.set(0, 0, 0);
    object.updateMatrixWorld(true);

    const inverse = new Matrix4().copy(object.matrixWorld).invert();
    const point = new Vector3();
    for (let i = 0; i < points.length; i += 3) {
      point
        .set(points[i] as number, points[i + 1] as number, points[i + 2] as number)
        .applyMatrix4(inverse);
      points[i] = point.x;
      points[i + 1] = point.y;
      points[i + 2] = point.z;
    }
    return points;
  }

  /** Grain size, as a multiple of the configured one. */
  setGrainScale(scale: number): void {
    this.field.setSizeScale(scale);
  }

  /**
   * Height of a drawn letter, as a multiple of the configured one. Redraws
   * whatever is currently held, so the change is visible without replaying.
   */
  setLetterScale(scale: number): void {
    if (this.letterScale === scale) return;
    this.letterScale = scale;
    if (this.lastShape === 'text' && this.lastText) {
      this.formText(this.lastText.text, 0.35, this.lastText.heightScale);
    }
  }

  /**
   * Moves the stage the dust draws on, redrawing whatever it currently holds so
   * the shape follows rather than being stranded where the stage used to be.
   */
  setCenter(center: Vector3): void {
    if (this.center.equals(center)) return;
    this.center.copy(center);

    if (this.lastShape === 'text' && this.lastText) {
      this.formText(this.lastText.text, 0.5, this.lastText.heightScale);
    } else if (this.lastShape === 'idle') {
      this.idle(0.5);
    }
  }

  /**
   * The resting state: a slow, sparkling nebula.
   *
   * This is what the child looks at for most of the time — between every
   * question and every answer — so it has to be worth looking at on its own.
   * A wide knotted cloud with a lazy drift reads as something alive and full
   * of possibility; the small even ball it used to be read as a loading
   * spinner made of dots.
   */
  idle(duration = 1.6): void {
    this.lastShape = 'idle';
    this.field.fadeTo(this.brightness * 0.78, 0.7);
    // Wander wide and slow. Nothing is being spelled out, so precision costs
    // nothing here and motion is the whole point.
    this.field.setDrift(0.026, 0.32);
    this.field.setWave(0.012, 8, 0.4);
    this.field.morphTo(
      this.keepAboveSurface(
        sampleNebula(this.field.count, {
          radius: this.idleRadius * this.nebulaScale,
          center: this.center,
        }),
      ),
      duration,
    );
  }

  /** Reach of the resting nebula, as a multiple of the configured radius. */
  setNebulaScale(scale: number): void {
    if (this.nebulaScale === scale) return;
    this.nebulaScale = scale;
    if (this.lastShape === 'idle') this.idle(0.5);
  }

  /** Draws text in dust. Returns false when the platform cannot rasterise it. */
  formText(text: string, duration = 1.5, heightScale = 1): boolean {
    const targets = sampleText(text, {
      count: this.field.count,
      targetHeight: this.letterHeight * heightScale * this.letterScale,
      maxWidth: this.maxWidth * this.letterScale,
      center: this.center,
      // Tight to the glyph, but with real depth through it: the letter should
      // be a slab of suspended dust the child could walk around, not pixels
      // stamped on an invisible pane — and not so loose that the strokes blur.
      jitter: 2.2,
      depth: 0.3,
    });
    if (!targets) return false;

    this.lastShape = 'text';
    this.lastText = { text, heightScale };
    // The light of an ordinary cloud, however many grains share it: they all
    // crowd into the strokes here, and three times the grains burn it white.
    this.field.fadeTo(this.brightness * Math.min(1, ORDINARY_COUNT / this.field.count), 0.5);
    // Barely any wander while the shape is held: 1.4 cm of drift is 5% of the
    // letter's height, and that is the difference between a letter and a smudge.
    this.field.setDrift(0.005, 0.45);
    this.field.setWave(0.003, 16, 0.6);
    this.field.morphTo(this.keepAboveSurface(targets), duration);
    return true;
  }

  /** Pours the dust into the silhouette of a model. */
  formShape(target: Object3D, duration = 1.7): boolean {
    const targets = sampleMesh(target, this.field.count);
    if (!targets) return false;

    // **Sampled in world space; these grains live in this field's own.**
    //
    // `sampleMesh` multiplies every vertex by its mesh's world matrix, which
    // is the only sane thing for it to do — it is handed an arbitrary model
    // from somewhere else in the scene. Every other shape here is built around
    // `this.center`, which is a position *inside this field*. In the preview
    // the two spaces happen to coincide, because the show sits at the origin
    // of a scene at the origin, so this went unnoticed for as long as the only
    // place anyone checked was a desktop window.
    //
    // In AR they do not coincide at all: the show hangs on an anchor that is
    // somewhere in the room and is scaled to fit it, and it hangs a further
    // half-metre up. Used unconverted, the silhouette lands a whole anchor
    // transform away from the animal it was sampled from — which is exactly
    // what was reported: «اجعل الغبار يذهب لتشكيل الكلب».
    this.intoFieldSpace(targets);

    this.lastShape = 'mesh';
    this.field.fadeTo(this.brightness, 0.4);
    // Neither ripple nor drift here: the silhouette has to match the model it
    // is about to hand over to.
    this.field.setWave(0);
    this.field.setDrift(0.003, 1.2);
    // A silhouette sampled from a model can reach below the surface just as a
    // letter can, so it goes through the same clamp.
    this.field.morphTo(this.keepAboveSurface(targets), duration);
    return true;
  }

  /**
   * Sends the dust round something, instead of gathering into a shape itself.
   *
   * For the moment after an answer, when the hologram is the thing being looked
   * at and the dust should be *attending* to it rather than competing with it.
   * A cloud that keeps swirling in place beside a new object reads as two
   * things sharing a table; a cloud circling it reads as one thing presenting
   * the other.
   *
   * The whole field turns rather than each grain being pushed round its own
   * circle: one rotation costs nothing per frame, and the drift already in the
   * grains keeps it from looking like a rigid wheel.
   */
  orbit(radius: number, duration = 0.9): void {
    this.lastShape = 'orbit';
    this.field.fadeTo(this.brightness * 0.85, 0.6);
    // Barely any drift and no wave: the travel is the motion here, and grains
    // wandering on top of it only blur the ring.
    this.field.setDrift(0.012, 0.2);
    this.field.setWave(0.004, 6, 0.3);
    this.field.morphTo(
      sampleOrbit(this.field.count, {
        radius,
        thickness: radius * 0.34,
        // Sampled around the origin on purpose. Every other shape here bakes
        // the centre into its points, but a ring has to *turn* about that
        // centre — and an Object3D only ever turns about its own. So the ring
        // is built at zero and the object is moved to the centre instead.
      }),
      duration,
    );
  }

  /**
   * A quick sideways shudder: the wordless «no».
   *
   * A spoken line alone is not enough at this age — the child is looking at
   * the letter, not reading the bubble, and half of them cannot read it
   * anyway. A head-shake is the one refusal that needs no language, and
   * shaking the cloud itself puts it where the child is already looking.
   *
   * Deliberately not a colour. Red is the thing this mode has always refused:
   * a child who is afraid of the buttons stops pressing them.
   */
  shake(seconds = 0.45): void {
    this.shakeLeft = seconds;
    this.shakeFor = seconds;
  }

  /**
   * Wind: the grains scatter while it lasts and settle when it stops.
   *
   * Done by driving the drift and wave the shader already applies, rather than
   * by moving anything. Every grain gets its own wander out of its own seed, so
   * the cloud comes apart unevenly the way a real one would — and it costs two
   * uniforms a frame, where re-sampling the cloud sixty times a second would
   * cost everything.
   *
   * The shape is never lost: the grains still know where they belong, so
   * letting go of the breath is enough to bring the letter back.
   */
  gust(strength: number): void {
    const force = Math.min(1, Math.max(0, strength));
    if (force <= 0.01 && this.gusting <= 0.01) {
      if (this.gusting !== 0) this.restoreAir();
      this.gusting = 0;
      return;
    }
    this.gusting = force;
    this.field.setDrift(0.004 + force * GUST_DRIFT, 0.3 + force * 2.6);
    this.field.setWave(0.003 + force * GUST_WAVE, 7, 0.5 + force * 3);
  }

  disperse(seconds = 1): void {
    this.field.fadeTo(0, seconds);
  }

  update(delta: number): void {
    this.field.update(delta);

    if (this.shakeLeft > 0) {
      this.shakeLeft = Math.max(0, this.shakeLeft - delta);
      // Decaying, so it reads as a shudder that settles rather than a wobble
      // somebody forgot to stop.
      const fade = this.shakeFor > 0 ? this.shakeLeft / this.shakeFor : 0;
      const swing = Math.sin((this.shakeFor - this.shakeLeft) * SHAKE_SPEED) * SHAKE_WIDTH * fade;
      this.field.object3D.position.set(swing, 0, 0);
      if (this.shakeLeft === 0) this.field.object3D.position.set(0, 0, 0);
      return;
    }

    if (this.lastShape === 'orbit') {
      this.spin += delta * ORBIT_SPEED;
      // Turned about the centre the ring was sampled around, not about the
      // object's own origin — otherwise the ring swings sideways instead of
      // going round, which looks like a wobble rather than an orbit.
      this.field.object3D.position.set(this.center.x, this.center.y, this.center.z);
      this.field.object3D.rotation.y = this.spin;
      this.field.object3D.rotation.z = ORBIT_TILT;
    } else if (this.spin !== 0) {
      this.spin = 0;
      this.field.object3D.position.set(0, 0, 0);
      this.field.object3D.rotation.set(0, 0, 0);
    }
  }

  /** Puts the air back to whatever the current shape asked for. */
  private restoreAir(): void {
    if (this.lastShape === 'orbit') {
      this.field.setDrift(0.012, 0.2);
      this.field.setWave(0.004, 6, 0.3);
      return;
    }
    if (this.lastShape === 'idle') {
      this.field.setDrift(0.026, 0.32);
      this.field.setWave(0.012, 8, 0.4);
      return;
    }
    this.field.setDrift(0.005, 0.45);
    this.field.setWave(0.003, 16, 0.6);
  }

  dispose(): void {
    this.field.dispose();
  }
}
