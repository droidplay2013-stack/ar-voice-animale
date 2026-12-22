import {
  AdditiveBlending,
  BackSide,
  CanvasTexture,
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Camera,
  type Material,
} from 'three';
import { filterForARMovement } from './textureQuality';
import type { Disposable } from '@/core/Disposable';
import { ParticleField } from './ParticleField';
import { drawSunglasses } from './sunglasses';
import { sampleSphere } from './ShapeSampler';

export type GuideExpression = 'happy' | 'asking' | 'excited' | 'thinking';

export interface GuideCharacterOptions {
  readonly radius?: number;
  readonly center?: Vector3;
  /** Sparkles orbiting the body. An accent, not the body. */
  readonly sparkleCount?: number;
  /** Ground height for the contact shadow, in world units. */
  readonly groundY?: number;
}

/** Deep navy rather than black: softer, and it never looks like a hole in AR. */
const FEATURE_COLOR = 0x14243c;
const BLINK_EVERY_SECONDS = 3.4;
const BLINK_DURATION = 0.12;
const BOB_HEIGHT = 0.013;
/** How fast a beat's bounce fades, per second. */
const DANCE_DECAY = 3.4;
/** Metres a full beat lifts the genie. Small: it is 7 cm tall. */
const DANCE_HOP = 0.022;
/** The continuous part of the dance, between beats. */
const DANCE_SWAY_LIFT = 0.008;
const DANCE_SWAY = 0.014;
/** Radians of lean at full energy. */
const DANCE_TILT = 0.22;

const BOB_SPEED = 1.35;

/**
 * How far a full blast of breath pushes, leans and lifts the genie.
 *
 * Several times the dance's own sway on purpose. Breath was the one effect a
 * child could not see working: it scattered the dust, and after a correct
 * answer the dust is a small cloud orbiting behind a bright solid letter, so
 * the most physical thing in the game read as nothing at all. Being visibly
 * blown about is what makes it breath rather than a button.
 */
const WIND_PUSH = 0.1;
const WIND_LEAN = 0.78;
const WIND_LIFT = 0.055;
/** How fast the lean follows the breath. Quick to take, slower to recover. */
const WIND_TAKE = 9;
const WIND_SETTLE = 3.4;
/**
 * The rest of what a *gale* is, beyond a bigger tilt.
 *
 * A lean alone reads as a bow however far it is taken: the body is the same
 * body, parked at an angle. What says "wind" is the things wind does to a soft
 * thing — it shoves it past its own width, squashes it, makes it screw up its
 * eyes, and will not hold it still.
 *
 *  - **Squash.** Stretched along the push and flattened across it. A body of
 *    light has nothing rigid in it, so holding its shape in a gale is the one
 *    thing it cannot plausibly do.
 *  - **Squint.** The single most readable cue there is, and the cheapest: eyes
 *    narrowed to a third. Everyone has stood in wind and done this.
 *  - **Brows down**, pressed against it.
 *  - **A buffet that grows.** The flutter used to be a fixed fraction of the
 *    lean, so a hard breath was a steady pose and a soft one was a steady pose.
 *    Wind is gusty, and the gustiness is what stops it looking like a dial.
 */
const WIND_SQUASH = 0.22;
const WIND_SQUINT = 0.66;
const WIND_BROW = 0.5;
/** Radians of flutter per unit of wind, and how fast it shakes. */
const WIND_BUFFET = 0.3;
const WIND_BUFFET_SPEED = 17;

/**
 * "فوفو" — the game's host, designed to stand in a real room.
 *
 * ### Shape: a genie, not a balloon
 *
 * A body of light with no legs and no tail — it simply floats. An earlier
 * version trailed a wisp of dust beneath it; it read as a comet and competed
 * with the magic dust for attention, which is the one thing the host must never
 * do.
 *
 * Two small motes serve as **hands**. They idle beside the body and reach out
 * to lead the dust while it draws, so the drawing visibly comes *from* the
 * genie rather than happening nearby at the same time.
 *
 * ### Body: two spheres, not a particle cloud
 *
 * A solid core with a vertical gradient and a fresnel rim, wrapped in a larger
 * back-faced sphere blended additively. Seen from inside, the shell's normals
 * face away from the camera, so brightness peaks directly behind the core and
 * fades to nothing at its edge — light spilling around a body, for two draw
 * calls. The usual answer is `UnrealBloomPass`, which a mid-range phone cannot
 * afford.
 *
 * ### Face: cuteness is mostly eyes
 *
 * Large eyes, set wide, each with a highlight **and** a counter-glint; brows and
 * blush for expression. The highlight is the difference between a painted dot
 * and a living eye.
 *
 * ### Built for AR
 *
 * - The **core is opaque**, never additive: additive alone vanishes against a
 *   bright wall, and this has to hold up over any real background.
 * - A **contact shadow** on the floor beneath it, growing and fading as it
 *   floats. Without one, anything hovering in AR looks pasted onto the screen.
 * - The shadow sits outside the billboarded group, so it stays flat on the
 *   ground while the face turns to follow the viewer.
 * - Features are chunky and low-frequency; thin detail shimmers badly on a
 *   phone once the camera is handheld.
 */
export class GuideCharacter implements Disposable {
  readonly object3D = new Group();

  private readonly billboard = new Group();
  private readonly core: Mesh;
  private readonly halo: Mesh;
  private readonly hands: Mesh[];
  private readonly shadow: Mesh;
  private readonly lightPool: Mesh;
  private readonly sparkles: ParticleField;
  private readonly face = new Group();
  private readonly eyes: Group[];
  private readonly brows: Mesh[];
  private readonly blushes: Mesh[];
  private readonly smile: Mesh;
  private readonly openMouth: Mesh;
  private readonly shades: Group;
  private shadesTexture: CanvasTexture | undefined;
  private readonly disposables: Material[] = [];
  private readonly browRestY: number;
  /** What the blink has the lids at: 1 open, near zero shut. */
  private lidOpenness = 1;
  private readonly groundY: number;

  private expression: GuideExpression = 'happy';
  private talking = false;
  /** How wide the mouth is singing, and where it is heading. */
  private singLevel = 0;
  private singTarget = 0;
  private clock = 0;
  /** Dance state: an impulse per beat, and how much music is playing. */
  private danceBounce = 0;
  private danceEnergy = 0;
  private danceClock = 0;
  private blinkTimer = BLINK_EVERY_SECONDS;
  private blinkRemaining = 0;
  private eyeOpenScale = 1;
  private visibility = 0;
  private roomLight = 1;
  private targetVisibility = 0;
  private fadeSeconds = 0.7;
  /** Reused so aiming at the viewer allocates nothing per frame. */
  private readonly eyeTarget = new Vector3();
  private readonly radius: number;
  /** Where the hands are reaching, in the billboard's own space. */
  private readonly reach = new Vector3();
  private reaching = false;
  /** How hard the wind is blowing, and how much of it the body has taken up. */
  private windTarget = 0;
  private wind = 0;

  constructor(options: GuideCharacterOptions = {}) {
    // Kept small on purpose: the guide presents the show, it is not the show.
    // At 0.105 its halo was a third of the frame height and dominated every
    // shot it appeared in.
    const radius = options.radius ?? 0.075;
    this.radius = radius;
    const center = options.center?.clone() ?? new Vector3();
    const groundY = options.groundY ?? 0;
    this.groundY = groundY;

    // ---- body ---------------------------------------------------------------
    const coreMaterial = new ShaderMaterial({
      uniforms: {
        uCore: { value: new Color(0xfff6de) },
        uEdge: { value: new Color(0xff9c33) },
        uRim: { value: new Color(0xffe2b0) },
        uOpacity: { value: 0 },
      },
      vertexShader: BODY_VERTEX_SHADER,
      fragmentShader: CORE_FRAGMENT_SHADER,
      transparent: true,
    });
    this.core = new Mesh(new SphereGeometry(radius, 44, 32), coreMaterial);
    // Named, not found by index: the body gained a tail and hands once already,
    // and every index-based lookup broke the moment it did.
    this.core.name = 'guide-core';
    this.core.renderOrder = 1;

    const haloMaterial = new ShaderMaterial({
      uniforms: {
        uGlow: { value: new Color(0xffc073) },
        uOpacity: { value: 0 },
      },
      vertexShader: BODY_VERTEX_SHADER,
      fragmentShader: HALO_FRAGMENT_SHADER,
      transparent: true,
      side: BackSide,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.halo = new Mesh(new SphereGeometry(radius * 1.5, 32, 24), haloMaterial);
    this.halo.name = 'guide-halo';
    this.halo.renderOrder = 0;

    // ---- hands --------------------------------------------------------------
    const wispGeometry = new SphereGeometry(1, 18, 14);
    const handMaterial = new ShaderMaterial({
      uniforms: {
        uCore: { value: new Color(0xfff6de) },
        uEdge: { value: new Color(0xffb457) },
        uRim: { value: new Color(0xffe2b0) },
        uOpacity: { value: 0 },
      },
      vertexShader: BODY_VERTEX_SHADER,
      fragmentShader: CORE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });
    this.disposables.push(handMaterial);
    this.hands = [-1, 1].map((side) => {
      const hand = new Mesh(wispGeometry, handMaterial);
      hand.name = 'guide-hand';
      hand.scale.setScalar(radius * 0.19);
      // Below the face, not beside it: level with the cheeks they read as ears.
      hand.position.set(side * radius * 1.15, -radius * 0.85, radius * 0.25);
      hand.renderOrder = 2;
      return hand;
    });

    this.sparkles = new ParticleField({
      count: options.sparkleCount ?? 240,
      size: 4.2,
      palette: [0xfff8ea, 0xffe0b0, 0xffc9de, 0xbfe9ff],
      glintShare: 0.3,
      swirl: 0.02,
    });
    this.sparkles.setShape(sampleSphere(this.sparkles.count, radius * 1.55, new Vector3(), 0.45));
    this.sparkles.object3D.renderOrder = 2;

    // ---- contact shadow (outside the billboard, flat on the floor) ----------
    const shadowMaterial = new ShaderMaterial({
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: SHADOW_VERTEX_SHADER,
      fragmentShader: SHADOW_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });
    // Wider than the body: a contact shadow is the cheapest and strongest cue
    // that something is *on* a surface rather than pasted over the picture of
    // one, and a shadow the same size as the object reads as a sticker.
    this.shadow = new Mesh(new CircleGeometry(radius * 2.1, 32), shadowMaterial);
    this.shadow.name = 'guide-shadow';
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = groundY - center.y + 0.002;
    this.shadow.renderOrder = -1;

    // ---- light on the table --------------------------------------------------
    // A glowing thing does not only block light, it *spills* it. The warm pool
    // beneath the genie is what makes the desk look lit by it rather than
    // merely occluded — the difference between a cut-out and a presence.
    this.lightPool = new Mesh(
      new CircleGeometry(radius * 3.4, 36),
      new ShaderMaterial({
        uniforms: {
          uOpacity: { value: 0 },
          uColor: { value: new Color(0xffb867) },
        },
        vertexShader: SHADOW_VERTEX_SHADER,
        fragmentShader: LIGHT_POOL_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );
    this.lightPool.name = 'guide-light-pool';
    this.lightPool.rotation.x = -Math.PI / 2;
    this.lightPool.position.y = groundY - center.y + 0.001;
    this.lightPool.renderOrder = -2;

    // ---- face ---------------------------------------------------------------
    const featureMaterial = new MeshBasicMaterial({
      color: FEATURE_COLOR,
      transparent: true,
      opacity: 0,
      // Drawn over the glow; without this the additive halo washes it out.
      depthTest: false,
    });
    const highlightMaterial = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthTest: false,
    });
    const blushMaterial = new MeshBasicMaterial({
      color: 0xff7d6b,
      transparent: true,
      opacity: 0,
      depthTest: false,
    });
    this.disposables.push(
      coreMaterial,
      haloMaterial,
      shadowMaterial,
      featureMaterial,
      highlightMaterial,
      blushMaterial,
    );

    const faceZ = radius * 0.99;
    const eyeRadius = radius * 0.28;
    const eyeSpacing = radius * 0.37;

    this.eyes = [-1, 1].map((side) => {
      const eye = new Group();
      const pupil = new Mesh(new CircleGeometry(eyeRadius, 28), featureMaterial);
      const highlight = new Mesh(new CircleGeometry(eyeRadius * 0.38, 18), highlightMaterial);
      highlight.position.set(-eyeRadius * 0.28, eyeRadius * 0.34, 0.001);
      const glint = new Mesh(new CircleGeometry(eyeRadius * 0.17, 12), highlightMaterial);
      glint.position.set(eyeRadius * 0.36, -eyeRadius * 0.28, 0.001);

      eye.add(pupil, highlight, glint);
      // Named because the face now holds more than one `Group`: the sunglasses
      // are one too, and anything picking eyes out by type would count them.
      eye.name = 'guide-eye';
      eye.position.set(side * eyeSpacing, radius * 0.07, faceZ);
      return eye;
    });

    // Brows carry more expression than any other single feature — but only if
    // they sit just above the eye. Placed high on the forehead they read as
    // detached marks and, on a sphere, drift towards the silhouette edge.
    this.browRestY = this.eyes[0]!.position.y + eyeRadius * 0.62;
    this.brows = [-1, 1].map((side) => {
      const brow = new Mesh(
        // Thick enough to survive at phone size: a hairline vanishes.
        new RingGeometry(eyeRadius * 0.88, eyeRadius * 1.26, 20, 1, Math.PI * 0.2, Math.PI * 0.6),
        featureMaterial,
      );
      brow.position.set(side * eyeSpacing, this.browRestY, faceZ);
      return brow;
    });

    this.blushes = [-1, 1].map((side) => {
      const blush = new Mesh(new CircleGeometry(eyeRadius * 0.62, 20), blushMaterial);
      blush.position.set(side * (eyeSpacing + eyeRadius * 0.72), -radius * 0.16, faceZ * 0.99);
      blush.scale.set(1, 0.66, 1);
      return blush;
    });

    this.smile = new Mesh(
      new RingGeometry(radius * 0.27, radius * 0.35, 30, 1, Math.PI * 1.1, Math.PI * 0.8),
      featureMaterial,
    );
    this.smile.position.set(0, radius * 0.04, faceZ);

    this.openMouth = new Mesh(new CircleGeometry(radius * 0.17, 26), featureMaterial);
    // Named so a test can find it without counting children — the face has
    // grown a pair of sunglasses since the last time something counted them.
    this.openMouth.name = 'guide-mouth';
    this.openMouth.position.set(0, -radius * 0.24, faceZ);
    this.openMouth.visible = false;

    // ---- sunglasses ---------------------------------------------------------
    // One drawn texture on one quad. The first version was two dark circles and
    // a bar, and it read as exactly that — flat discs stuck on a face. Glasses
    // are mostly highlights, and highlights are curves and gradients: a canvas
    // draws those, primitive geometry cannot.
    this.shades = new Group();
    this.shades.name = 'guide-shades';
    const art = drawSunglasses();
    if (art) {
      const texture = new CanvasTexture(art.canvas);
      filterForARMovement(texture);
      this.shadesTexture = texture;
      const lensWidth = radius * 1.72;
      const lenses = new Mesh(
        new PlaneGeometry(lensWidth, lensWidth / art.aspect),
        new MeshBasicMaterial({
          map: texture,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      lenses.position.set(0, radius * 0.07, faceZ * 1.03);
      this.shades.add(lenses);
    }
    this.shades.visible = false;

    this.face.name = 'guide-face';
    this.face.add(...this.brows, ...this.eyes, ...this.blushes, this.smile, this.openMouth, this.shades);
    this.face.traverse((node) => {
      node.renderOrder = 3;
    });

    this.billboard.add(this.halo, this.core, ...this.hands, this.sparkles.object3D, this.face);
    this.object3D.add(this.billboard, this.shadow);
    this.setCenter(center);
    this.object3D.visible = false;
    this.setExpression('happy');
  }

  get isTalking(): boolean {
    return this.talking;
  }

  get currentExpression(): GuideExpression {
    return this.expression;
  }

  /**
   * Puts sunglasses on, or takes them off.
   *
   * A costume change rather than an expression: it says the genie is in a
   * different *situation*, which is more legible to a child at arm's length
   * than any amount of eyebrow. Worn at the party, never in the studio.
   */
  setSunglasses(on: boolean): void {
    this.shades.visible = on;
    // The eyes stay where they are, hidden behind the lenses. Removing them
    // would mean rebuilding the whole face to take the glasses off again.
    for (const eye of this.eyes) eye.visible = !on;
    for (const brow of this.brows) brow.visible = !on;
  }

  setExpression(expression: GuideExpression): void {
    this.expression = expression;
    this.eyeOpenScale = expression === 'excited' ? 1.22 : expression === 'thinking' ? 0.74 : 1;
    for (const eye of this.eyes) eye.scale.set(this.eyeOpenScale, this.eyeOpenScale, 1);

    // Brows are always present — a face without them looks blank — and they
    // lift, tilt and cock to carry the expression.
    const lift =
      expression === 'excited' ? 0.028 : expression === 'asking' ? 0.018 : expression === 'thinking' ? -0.004 : 0;
    this.brows.forEach((brow, index) => {
      brow.position.y = this.browRestY + lift;
      // One brow cocked is the whole vocabulary of "hmm?".
      brow.rotation.z = expression === 'thinking' ? (index === 0 ? 0.3 : -0.08) : 0;
    });

    // A small head tilt says "hmm?" more clearly than any change of feature.
    this.face.rotation.z = expression === 'thinking' ? 0.13 : expression === 'asking' ? -0.07 : 0;
    for (const blush of this.blushes) blush.visible = expression !== 'thinking';
    this.applyMouth();
  }

  /**
   * Sings: the mouth follows the music rather than a fixed rhythm.
   *
   * `setTalking` opens and closes on a clock of its own, which is right for
   * speech — a sentence has a cadence the sound does not tell us about. Singing
   * is the opposite: the loudness *is* the mouth. A mouth flapping at a steady
   * rate over music reads as a puppet, and a mouth that follows the track reads
   * as the thing making it.
   *
   * Pass 0, or stop calling it, and the mouth closes over about a second.
   */
  setSinging(level: number): void {
    // Clamped even though the opening below is clamped again: the level comes
    // from an analyser, and keeping a wild number out of the chased value is
    // cheaper than reasoning about how long it would take to decay back.
    this.singTarget = Math.min(Math.max(level, 0), 1);
  }

  setTalking(talking: boolean): void {
    this.talking = talking;
    this.applyMouth();
  }

  /** Overall size, as a multiple of the configured radius. */
  /**
   * Reach towards a point in world space — where the dust is being drawn.
   *
   * The hands lead the shape rather than following it, which is the difference
   * between a genie drawing something and a genie standing next to something
   * that happens to be forming.
   */
  /**
   * Whether the hands are held out rather than resting beside the body.
   *
   * `reaching` is a latch — once set, only `stopReaching` clears it — so a
   * caller that simply stops calling `reachTowards` leaves the hands stuck
   * out. This is how that is checked from outside.
   */
  get isReaching(): boolean {
    return this.reaching;
  }

  reachTowards(target: Vector3): void {
    this.object3D.worldToLocal(this.reach.copy(target));
    this.reaching = true;
  }

  /** Hands back to rest. */
  stopReaching(): void {
    this.reaching = false;
  }

  setScale(scale: number): void {
    this.object3D.scale.setScalar(scale);
  }

  /**
   * Matches the genie's brightness to the room it is standing in.
   *
   * A luminous character at fixed brightness is the single loudest tell that a
   * scene was composited: in a dim room nothing else is that bright, so the eye
   * reads it as a picture laid over the camera rather than a thing in front of
   * it. Clamped, because a genie has to stay visible even in the dark — it is
   * still made of light.
   */
  setRoomLight(intensity: number): void {
    this.roomLight = Math.min(Math.max(intensity, 0.45), 1.35);
  }

  show(seconds = 0.7): void {
    this.object3D.visible = true;
    this.targetVisibility = 1;
    this.fadeSeconds = seconds;
    this.sparkles.fadeTo(0.5, seconds);
  }

  hide(seconds = 0.5): void {
    this.targetVisibility = 0;
    this.fadeSeconds = seconds;
    this.sparkles.fadeTo(0, seconds);
  }

  /**
   * Dances to the music.
   *
   * Two motions, because a character that only bobs on the beat looks like a
   * metronome. The **bounce** is an impulse on each beat that decays, so it
   * lands with the drum; the **sway** is continuous and scaled by how much
   * music is playing, so the genie keeps moving between beats and goes still
   * when the track does. Together they read as dancing rather than as counting.
   *
   * Pass zeroes — or stop calling it — and the genie returns to its ordinary
   * float over about a second. Nothing has to be switched off.
   */
  danceTo(beat: number, energy: number): void {
    this.danceEnergy = Math.min(Math.max(energy, 0), 1);
    // Taken rather than added: a dense track fires beats faster than one decays,
    // and adding them would wind the genie up until it left the floor.
    this.danceBounce = Math.max(this.danceBounce, Math.min(Math.max(beat, 0), 1));
  }

  /** Moves the guide, keeping its shadow on the ground where it belongs. */
  setCenter(center: Vector3): void {
    this.object3D.position.copy(center);
    this.shadow.position.y = this.groundY - center.y + 0.002;
    this.lightPool.position.y = this.groundY - center.y + 0.001;
  }

  /**
   * How hard the child is blowing, 0 to 1.
   *
   * The genie is pushed downwind, leans into the push and is lifted off its
   * float, and its sparkles stream past it. Chased rather than assigned, in
   * both directions: breath through a microphone jumps frame to frame, and a
   * character that jumps with it reads as a glitch. It takes the wind about
   * three times faster than it recovers from it, which is what makes letting
   * go look like relief rather than a rewind.
   *
   * Nothing has to be switched off: pass zero, or stop calling it, and the
   * genie drifts back to its ordinary float.
   */
  setWind(strength: number): void {
    this.windTarget = Math.min(Math.max(strength, 0), 1);
  }

  /** How much wind the body has actually taken up, for tests and the panel. */
  get windLean(): number {
    return this.wind;
  }

  /**
   * Turns the guide to look at the viewer.
   *
   * Copying the camera's rotation — the usual billboard — is wrong for a
   * character standing off to one side: its face ends up parallel to the screen,
   * so its gaze runs *past* the viewer rather than at them, and it reads as
   * looking away. Aiming at the camera's actual position makes it meet the
   * child's eyes from wherever it stands, which matters more in AR, where the
   * viewer walks around it.
   */
  faceCamera(camera: Camera): void {
    camera.getWorldPosition(this.eyeTarget);
    this.billboard.lookAt(this.eyeTarget);
  }

  update(delta: number, camera?: Camera): void {
    this.clock += delta;
    this.sparkles.update(delta);
    this.updateVisibility(delta);

    // The bounce falls away on its own, so a track that stops leaves the genie
    // settling rather than frozen mid-hop.
    this.danceBounce = Math.max(0, this.danceBounce - delta * DANCE_DECAY);
    this.danceClock += delta * (1 + this.danceEnergy * 1.6);

    // Float and breathe: absolute stillness reads as "switched off".
    const lift =
      Math.sin(this.clock * BOB_SPEED) * BOB_HEIGHT +
      this.danceBounce * DANCE_HOP +
      Math.abs(Math.sin(this.danceClock * 3.1)) * this.danceEnergy * DANCE_SWAY_LIFT;
    // Taken quickly and given back slowly, so a gust lands and then eases off.
    const windChase = this.windTarget > this.wind ? WIND_TAKE : WIND_SETTLE;
    this.wind += (this.windTarget - this.wind) * Math.min(delta * windChase, 1);

    // A flutter on top of the push, so a held breath is a body being buffeted
    // rather than one parked at an angle. Two waves at unrelated speeds, not
    // one: a single sine is a pendulum, and a pendulum is a mechanism.
    const buffet =
      this.wind > 0.01
        ? (Math.sin(this.clock * WIND_BUFFET_SPEED) * 0.7 +
            Math.sin(this.clock * WIND_BUFFET_SPEED * 0.41 + 1.7) * 0.3) *
          WIND_BUFFET *
          this.wind
        : 0;

    this.billboard.position.y = lift + this.wind * WIND_LIFT;
    // A tilt from side to side, out of phase with the hop: a body that rises
    // and leans at the same instant reads as a spring, not a dancer.
    this.billboard.rotation.z =
      Math.sin(this.danceClock * 1.55) * this.danceEnergy * DANCE_TILT -
      (this.wind + buffet) * WIND_LEAN;
    this.billboard.position.x =
      Math.sin(this.danceClock * 1.55) * this.danceEnergy * DANCE_SWAY +
      (this.wind + buffet * 0.4) * WIND_PUSH;
    // Squashed by the air it is being pushed through: wider along the push,
    // flatter across it. The breathing pulse stays underneath, so the body is
    // still alive while it is being blown about.
    const breath = 1 + Math.sin(this.clock * 1.9) * 0.017;
    const squash = this.wind * WIND_SQUASH;
    this.core.scale.set(breath * (1 + squash), breath * (1 - squash * 0.75), breath);
    const haloPulse = 1 + Math.sin(this.clock * 1.9 + 0.6) * 0.03;
    this.halo.scale.set(haloPulse * (1 + squash * 1.3), haloPulse * (1 - squash), haloPulse);

    // The shadow goes with the push. It sits outside the billboarded group so
    // that it stays flat on the ground, which also means nothing moves it — and
    // at this strength the body is shoved further than its own width, so a
    // shadow left behind is a genie that has come unstuck from the floor.
    this.shadow.position.x = this.billboard.position.x * 0.8;

    // The shadow answers the float: higher means larger and fainter. This is
    // what tells the eye the guide is above the floor rather than stuck to it.
    const rise = (lift + BOB_HEIGHT) / (BOB_HEIGHT * 2);
    this.shadow.scale.setScalar(1 + rise * 0.14);
    // Deep enough to be seen against a lit desk. A shadow that is only just
    // visible does the job of no shadow at all: the genie goes back to looking
    // painted onto the picture instead of standing in it.
    (this.shadow.material as ShaderMaterial).uniforms['uOpacity']!.value =
      this.visibility * (0.62 - rise * 0.14);

    this.updateHands(delta);

    // The sparkles stream when the wind is up: they are the only part of the
    // genie that is already loose, so they are what shows the air moving.
    this.sparkles.object3D.rotation.y = this.clock * (0.22 + this.wind * 2.6);
    this.sparkles.object3D.rotation.x = Math.sin(this.clock * 0.3) * 0.2;
    this.sparkles.object3D.position.x = this.wind * WIND_PUSH * 1.8;
    // Streamed out downwind as well as pushed: loose motes in a gale trail
    // behind the thing they belong to rather than orbiting it politely.
    this.sparkles.object3D.scale.set(1 + this.wind * 0.9, 1 - this.wind * 0.3, 1);

    this.updateBlink(delta);
    // Every frame, and not only when the lids move. `updateBlink` returns
    // without touching them on almost every frame, so leaving the eyes to it
    // means the squint arrives at the next blink — which is to say, seconds
    // after the child started blowing. Whether it runs before or after the
    // blink makes no difference, and was tried: the blink repaints through the
    // same one writer either way.
    this.paintEyes();

    // Chased rather than assigned: raw loudness jitters frame to frame, and a
    // mouth that jitters with it looks broken rather than expressive. Opening
    // is quicker than closing, which is how a mouth actually moves.
    const chase = this.singTarget > this.singLevel ? 18 : 7;
    this.singLevel += (this.singTarget - this.singLevel) * Math.min(delta * chase, 1);

    if (this.singLevel > 0.01) {
      // A floor under it so the mouth never shuts completely mid-phrase, and a
      // little wobble on top so a held note is not a frozen O.
      const wobble = 1 + Math.sin(this.clock * 11) * 0.12;
      const openness = Math.min(0.25 + this.singLevel * 1.15, 1.35) * wobble;
      this.openMouth.scale.set(1 + openness * 0.3, openness, 1);
    } else if (this.talking) {
      const openness = 0.3 + 0.7 * Math.abs(Math.sin(this.clock * 9.5) * Math.cos(this.clock * 3.7));
      this.openMouth.scale.set(1 + openness * 0.25, openness, 1);
    }

    if (camera) this.faceCamera(camera);
  }

  dispose(): void {
    this.shadesTexture?.dispose();
    this.sparkles.dispose();
    this.core.geometry.dispose();
    this.halo.geometry.dispose();
    // Shared by both hands, so once is enough.
    this.hands[0]?.geometry.dispose();
    this.shadow.geometry.dispose();
    this.face.traverse((node) => {
      if (node instanceof Mesh) node.geometry.dispose();
    });
    for (const material of this.disposables) material.dispose();
    this.object3D.removeFromParent();
  }

  private updateVisibility(delta: number): void {
    if (this.visibility === this.targetVisibility) return;

    const step = delta / Math.max(this.fadeSeconds, 0.01);
    const difference = this.targetVisibility - this.visibility;
    this.visibility =
      Math.abs(difference) <= step
        ? this.targetVisibility
        : this.visibility + Math.sign(difference) * step;

    (this.core.material as ShaderMaterial).uniforms['uOpacity']!.value = this.visibility;
    // Everything the genie emits is scaled by the room, so it sits in the same
    // exposure as the furniture around it.
    (this.halo.material as ShaderMaterial).uniforms['uOpacity']!.value =
      this.visibility * this.roomLight;
    (this.lightPool.material as ShaderMaterial).uniforms['uOpacity']!.value =
      this.visibility * 0.55;
    this.face.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const material = node.material as MeshBasicMaterial;
      // Blush stays translucent even at full visibility.
      material.opacity = this.visibility * (this.blushes.includes(node) ? 0.34 : 1);
    });
    this.object3D.visible = this.visibility > 0.001;
  }

  private updateHands(delta: number): void {
    const settle = Math.min(delta * 6, 1);
    for (let i = 0; i < this.hands.length; i++) {
      const hand = this.hands[i] as Mesh;
      const side = i === 0 ? -1 : 1;
      const restX = side * this.radius * 1.15;
      const restY = -this.radius * 0.85 + Math.sin(this.clock * 1.7 + i) * this.radius * 0.12;

      const targetX = this.reaching ? this.reach.x * 0.45 + side * this.radius * 0.5 : restX;
      const targetY = this.reaching ? this.reach.y * 0.45 + this.radius * 0.2 : restY;
      const targetZ = this.reaching ? this.radius * 0.5 : this.radius * 0.2;

      hand.position.x += (targetX - hand.position.x) * settle;
      hand.position.y += (targetY - hand.position.y) * settle;
      hand.position.z += (targetZ - hand.position.z) * settle;
      (hand.material as ShaderMaterial).uniforms['uOpacity']!.value = this.visibility;
    }
  }

  private applyMouth(): void {
    this.openMouth.visible = this.talking || this.singLevel > 0.01 || this.expression === 'excited';
    this.smile.visible = !this.openMouth.visible;
    if (!this.talking && this.singLevel <= 0.01) this.openMouth.scale.set(1.15, 0.95, 1);
  }

  private updateBlink(delta: number): void {
    if (this.blinkRemaining > 0) {
      this.blinkRemaining -= delta;
      if (this.blinkRemaining <= 0) this.setEyeLids(1);
      return;
    }

    this.blinkTimer -= delta;
    if (this.blinkTimer > 0) return;

    // Randomised, so blinking never settles into a machine rhythm.
    this.blinkTimer = BLINK_EVERY_SECONDS * (0.7 + Math.random() * 0.6);
    this.blinkRemaining = BLINK_DURATION;
    this.setEyeLids(0.08);
  }

  private setEyeLids(openness: number): void {
    this.lidOpenness = openness;
    this.paintEyes();
  }

  /**
   * Writes the eyes, from the two things that close them.
   *
   * One writer, because there are two: a blink, which is a moment, and the
   * wind, which lasts. Each setting `scale.y` for itself meant whichever ran
   * second won, and the squint vanished on every blink.
   */
  private paintEyes(): void {
    const squint = 1 - this.wind * WIND_SQUINT;
    for (const eye of this.eyes) eye.scale.y = this.eyeOpenScale * this.lidOpenness * squint;
    // And the brows come down against it, which is the other half of the face
    // everyone makes in wind.
    for (const brow of this.brows) {
      brow.position.y = this.browRestY - this.wind * WIND_BROW * this.browRestY * 0.22;
    }
  }
}

const BODY_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform vec3 uRim;
  uniform float uOpacity;

  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    float facing = max(dot(vNormal, vViewDir), 0.0);
    // Fresnel: the shallower the angle, the brighter — light escaping the edge.
    float fresnel = pow(1.0 - facing, 2.6);
    // A soft top-down lift keeps the sphere from reading as a flat disc.
    float lift = smoothstep(-1.0, 1.0, vNormal.y);

    vec3 color = mix(uEdge, uCore, clamp(facing * 0.68 + lift * 0.42, 0.0, 1.0));
    color += uRim * fresnel * 1.1;

    // Opaque on purpose: over a camera feed, a translucent body disappears
    // against anything bright.
    gl_FragColor = vec4(color, uOpacity);
  }
`;

const HALO_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uGlow;
  uniform float uOpacity;

  varying vec3 vNormal;
  varying vec3 vViewDir;

  void main() {
    // Seen from inside, the normal faces away: -1 straight behind the core,
    // 0 at the shell's silhouette. Brightness therefore peaks behind the body
    // and fades to nothing at the edge.
    float facing = dot(vNormal, vViewDir);
    float glow = pow(max(-facing, 0.0), 2.2);
    gl_FragColor = vec4(uGlow * glow, glow * uOpacity * 0.85);
  }
`;

const SHADOW_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Warm light spilled onto whatever the genie is floating over. */
const LIGHT_POOL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  varying vec2 vUv;

  void main() {
    float distance = length(vUv - 0.5) * 2.0;
    // Falls away faster than a shadow: spilled light has no edge at all.
    float pool = exp(-distance * distance * 3.2);
    gl_FragColor = vec4(uColor * pool, pool * uOpacity);
  }
`;

const SHADOW_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    // Soft-edged blob, densest in the middle — a real contact shadow, not a disc.
    float distance = length(vUv - 0.5) * 2.0;
    float alpha = pow(max(1.0 - distance, 0.0), 2.2);
    gl_FragColor = vec4(0.03, 0.05, 0.09, alpha * uOpacity);
  }
`;
