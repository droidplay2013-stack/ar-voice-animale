import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Object3D,
} from 'three';
import { filterForARMovement } from './textureQuality';
import type { Disposable } from '@/core/Disposable';
import { rasteriseGlyph, type GlyphRaster } from './ShapeSampler';

/**
 * The letter the dust leaves behind: a solid of coloured glass.
 *
 * ### Why the dust alone could never look real
 *
 * Additive particles *add* light and nothing else. They have no continuous
 * edge, no dark side and they hide nothing behind them — and solidity, to an
 * eye, is precisely the act of **blocking** light rather than adding it. No
 * amount of tuning grain size or density fixes that, because the missing thing
 * is not detail, it is opacity.
 *
 * So the shape the child asked for becomes an actual object, and the dust goes
 * back to being what dust should be: the *act* of making it.
 *
 * ### How it is built
 *
 * One quad, carrying the same rasterised glyph the dust is sampled from — so
 * the two line up exactly — plus a **distance field** computed from it. That
 * field is the trick: distance-from-edge stands in for thickness, which gives
 * the shader everything a gem needs and a flat cut-out cannot have:
 *
 *  - a **bevel normal**, from the gradient of the field, so the surface turns
 *  - **depth of colour**, deepening where the stone is thick
 *  - a **fresnel rim**, brightest where the stone thins to its edge
 *  - a **specular glint** that moves as the child moves
 *
 * A true extrusion would be more honest, but it needs contour tracing and a
 * mesh per glyph; this is one texture and one quad, and on a desk — where the
 * letter is seen nearly face on — the difference is not visible.
 */

export interface GlyphGemOptions {
  /** Height of the drawn glyph in metres. */
  readonly height?: number;
  /** Width it is fitted into, so a wide shape cannot sprawl. */
  readonly maxWidth?: number;
  /** Deep core colour and bright edge colour. */
  readonly core?: number;
  readonly edge?: number;
  readonly resolution?: number;
}

/**
 * Stones to cut from, deep core first and bright rim second.
 *
 * A different one per shape, so a child who asks for six letters gets six
 * jewels rather than the same violet six times. Chosen as real gemstones read —
 * a saturated dark heart with a much lighter, slightly shifted rim — because a
 * single flat colour lit from one side looks like plastic however bright it is.
 */
/**
 * Seconds the stone takes to crystallise out of the dust.
 *
 * **A fade was never going to do this.** The dust gathers for the best part of
 * two seconds, arrives in the shape of the letter, and then the stone was
 * simply cross-faded over the top of it — opacity 0 to 1, the whole letter at
 * once, every part of it equally. That is a slide changing, and an eye reads it
 * as one: nothing *became* anything.
 *
 * What the dust actually leaves behind is a distance field, and a distance
 * field already knows where the stone is thick. So the solid grows outward from
 * its own thick core, the way a crystal grows — the spine of an alif appears
 * first and the stroke thickens into being around it, with a bright front at
 * the boundary doing what the heat of forming would do. Asked for as «أريد
 * للحرف أن يتجسد بشكل أكثر جمالاً وواقعية».
 *
 * A little shorter than the fade it runs under, so the stone has finished
 * forming before it has finished arriving: a crystallisation front still
 * travelling while the letter is already solid reads as a texture sliding
 * across it rather than as the letter coming into being.
 */
const CRYSTALLISE = 0.75;

/**
 * How much wider than the letter the glow quad is.
 *
 * Wide enough that the light has somewhere to fall off into, and no wider:
 * every pixel past the falloff is a fragment shaded to nothing.
 */
const GLOW_SPREAD = 2.2;

/** How many copies are stacked to give the stone a side. */
const GEM_LAYERS = 14;

/** How deep the stack goes, as a fraction of the glyph height. */
const GEM_DEPTH = 0.14;

export const JEWELS: readonly { readonly core: number; readonly edge: number }[] = [
  { core: 0x8b3ad6, edge: 0xffb3f0 }, // amethyst
  { core: 0x1d8fc9, edge: 0x9ff5ff }, // aquamarine
  { core: 0x18a86f, edge: 0xa5ffd2 }, // emerald
  { core: 0xd63a63, edge: 0xffc2b8 }, // ruby
  { core: 0xd99a1a, edge: 0xffefc0 }, // topaz
  { core: 0x4257d6, edge: 0xc9d3ff }, // sapphire
];

/**
 * How much bigger the stone gets at full cheer.
 *
 * Was half again, which a child could not see happening. Raised until the
 * growth was unmistakable and then backed off: at double, a tall letter's dots
 * ran off the top of the frame and it collided with the picture beside it. This
 * is the most it can grow and still be a letter on a table.
 */
/*
 * Raised from 0.8 on request — «اجعل الحرف يكبر اكثر عن الصراخ بشكل مستمر».
 * The note above still holds and is the price: a tall letter's dots now do
 * reach the top of the frame at a full shout, and a very swollen one comes
 * close to the genie beside it. That is the trade the request asks for, and a
 * shout the child can plainly see outweighs a dot clipped at full volume.
 */
const EXCITEMENT_GROWTH = 1.2;
/** How fast the stone chases the cheer, per second. */
const EXCITEMENT_CHASE = 6;
/**
 * Upward metres per second at a full clap.
 *
 * Was 0.5, which at this gravity is a four-centimetre hop — real, and too small
 * to notice on a phone held at arm's length. This peaks at ten centimetres,
 * about half the letter's own height: plainly a jump, and still inside the
 * frame, which a full letter-height hop was not.
 */
const JUMP_SPEED = 0.8;
/** Stronger than the real thing, so the hop is quick enough to read as one. */
const GRAVITY = 3.2;
/**
 * How long one turn takes, for a finger snap.
 *
 * Short. A snap is an instant, and the answer to it should be over before the
 * child wonders whether it worked — but not so fast that the letter's depth
 * goes by unseen, which is the whole reason for turning it at all.
 */
const SPIN_SECONDS = 0.7;
/**
 * How high a full whistle carries the letter, in metres.
 *
 * Lower than the clap's peak, and deliberately: the hop is over in a moment
 * and a frame can afford it, while this is *held* — at thirteen centimetres
 * the letter sat with its top cut off for as long as the child kept whistling.
 */
const HOVER_HEIGHT = 0.075;
/** How fast it rises and falls, per second. */
const HOVER_CHASE = 5;
/**
 * How far a full breath tips the letter over, in radians.
 *
 * **This is the whole difference between a breath and a whistle.** Blowing
 * used to move nothing but the dust and the genie, and the child is looking at
 * the letter — so the two sustained effects read as the same gesture, which is
 * what was reported («النفخ لا زال كما الصفير تقريبا»). A whistle *lifts*; a
 * breath *tips*. Different axes, so neither can be mistaken for the other, and
 * a child blowing at a letter and watching it lean away has been told exactly
 * what their breath did.
 *
 * Twenty degrees. Enough to be unmistakable at arm's length, and short of the
 * angle where a fourteen-layer letter starts showing its edge and reads as the
 * snap's turn instead.
 */
const LEAN_ANGLE = 0.35;
/**
 * How fast it tips and recovers, per second.
 *
 * It takes the wind faster than it lets it go, so releasing reads as the
 * letter righting itself rather than as a slider being dragged back.
 */
const LEAN_CHASE = 6;
const LEAN_RECOVER = 2.4;

export class GlyphGem implements Disposable {
  readonly object3D = new Group();

  private readonly mesh: InstancedMesh;
  private readonly geometry: PlaneGeometry;
  private readonly material: ShaderMaterial;
  private readonly glow: Mesh;
  private readonly glowGeometry: PlaneGeometry;
  private readonly glowMaterial: ShaderMaterial;
  private texture: CanvasTexture | undefined;
  private readonly height: number;
  private readonly maxWidth: number;
  private readonly resolution: number;
  private visibility = 0;
  /** How much of the stone has crystallised, 0 to 1. See `CRYSTALLISE`. */
  private forming = 0;
  /** The mesh's size and rest offset, before excitement and hopping. */
  private quad = 1;
  private restX = 0;
  private restY = 0;
  private excitement = 0;
  private shownExcitement = 0;
  /**
   * How bright the child's actual room is, 1 being an ordinary lit one.
   *
   * The letter is the brightest thing on the screen and it was ignoring the
   * room entirely — which is the exact failure `LightSense` exists to prevent
   * and documents in its own first paragraph. A brilliant stone floating in a
   * dim bedroom is rejected by the eye however well it is anchored, because
   * nothing else in the room is that bright.
   */
  private roomLight = 1;

  /** Seconds left of the snap's turn. */
  private spinLeft = 0;
  /** Where the whistle wants the letter, and where it currently is. */
  private hoverWanted = 0;
  private hovering = 0;
  private leanWanted = 0;
  private leaning = 0;
  private lift = 0;
  private liftSpeed = 0;
  private target = 0;
  private fadeSeconds = 0.6;
  private clock = 0;

  constructor(options: GlyphGemOptions = {}) {
    this.height = options.height ?? 0.19;
    this.maxWidth = options.maxWidth ?? 0.26;
    this.resolution = options.resolution ?? 256;

    this.material = new ShaderMaterial({
      uniforms: {
        uMap: { value: null },
        uCore: { value: new Color(options.core ?? JEWELS[0]!.core) },
        uEdge: { value: new Color(options.edge ?? JEWELS[0]!.edge) },
        uOpacity: { value: 0 },
        uGlass: { value: 0.25 },
        uThickness: { value: GEM_DEPTH },
        uTime: { value: 0 },
        /**
         * How much of the stone has crystallised, 0 to 1.
         *
         * Not the same thing as `uOpacity`, which is the stone fading. See
         * `CRYSTALLISE` and the fragment shader for what this does and why a
         * fade alone was never going to be enough.
         */
        uForm: { value: 0 },
      },
      vertexShader: GEM_VERTEX_SHADER,
      fragmentShader: GEM_FRAGMENT_SHADER,
      transparent: true,
      // Seen from both sides: a child walking round the desk must not find the
      // letter has vanished because they crossed its plane.
      side: DoubleSide,
      /**
       * **Never true, and it was tried.**
       *
       * Depth writing was turned on for the settled letter on the reasoning
       * that an opaque stack should sort itself honestly rather than lean on
       * the order it happens to be filled in. It cannot. The layers are offset
       * along the quad's own -z, so which of them is nearest the child depends
       * on which side of the letter the child is standing — and this material
       * is DoubleSide precisely because they walk round the desk. From the far
       * side the backmost layer is the *nearest*, writes depth first, and the
       * front face is then rejected behind it: the letter turns into a dark
       * slab of its own interior. Which is what it did.
       *
       * The stack is filled back first so the face lands last and on top. That
       * is the sort, and it only works while nothing writes depth.
       */
      depthWrite: false,
    });

    // A stack of copies rather than one quad. The bevel below recovers a *lit*
    // edge from a flat picture, which is most of what says "carved" — but not
    // depth: moving the phone left the stone unchanged, and in AR that is the
    // tell. Parallax is how an eye decides something is really there.
    this.geometry = new PlaneGeometry(1, 1);
    // **Back to front.** The stone is transparent and writes no depth — it has
    // to be, for the glass — so the layers blend in the order they are drawn and
    // nothing sorts them. Filled front-first, thirteen darker copies painted
    // over the bright face turned the whole letter to soot. Filled back-first,
    // the face lands last and on top, which is where a face belongs.
    const layer = new Float32Array(GEM_LAYERS);
    for (let i = 0; i < GEM_LAYERS; i++) layer[i] = 1 - i / (GEM_LAYERS - 1);
    this.geometry.setAttribute('aLayer', new InstancedBufferAttribute(layer, 1));

    this.mesh = new InstancedMesh(this.geometry, this.material, GEM_LAYERS);
    this.mesh.name = 'glyph-gem';
    // The instances are offset inside the shader, so three cannot see how far
    // the stack reaches and culls it the moment the front face leaves the view.
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;

    // ---- the light it spills ------------------------------------------------
    //
    // **The letter was the brightest thing in the room and lit nothing.** It
    // has a fresnel rim, which is light *on* its own edge, and a silhouette
    // shadow, which is light it blocks — and between the two, nothing at all
    // in the air around it. An eye reads a bright object with no spill as a
    // picture of a bright object, which over a camera feed is exactly the
    // failure this whole file was written to avoid.
    //
    // It is the genie's own trick, which has been proven here already: a cheap
    // additive surface standing in for a bloom pass a mid-range phone cannot
    // afford. One quad, drawn before the stack so it sits behind it.
    this.glowMaterial = new ShaderMaterial({
      uniforms: {
        uMap: { value: null },
        uTint: { value: new Color(options.edge ?? JEWELS[0]!.edge) },
        uOpacity: { value: 0 },
        uSpread: { value: GLOW_SPREAD },
        uAmount: { value: 1 },
      },
      vertexShader: GLOW_VERTEX_SHADER,
      fragmentShader: GLOW_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    });
    this.glowGeometry = new PlaneGeometry(1, 1);
    this.glow = new Mesh(this.glowGeometry, this.glowMaterial);
    this.glow.name = 'glyph-gem-glow';
    this.glow.frustumCulled = false;
    this.glow.visible = false;

    // Order matters and sorting will not save us: both surfaces are
    // transparent and write no depth, so whichever is added first is drawn
    // first. The glow goes under the stone, never over it.
    this.object3D.add(this.glow);
    this.object3D.add(this.mesh);
  }

  /**
   * How much light the stone throws into the air, 1 being the built-in amount.
   *
   * A dial rather than a constant because it is the one part of this effect
   * that can only be judged in a real room: a bright kitchen swallows it and a
   * dim bedroom can be washed out by it. 0 removes it completely.
   */
  setGlow(amount: number): void {
    this.glowMaterial.uniforms['uAmount']!.value = Math.max(amount, 0);
  }

  get isShowing(): boolean {
    return this.target > 0;
  }

  /** The raster behind the current glyph, for whatever else needs its shape. */
  get raster(): GlyphRaster | undefined {
    return this.currentRaster;
  }

  private currentRaster: GlyphRaster | undefined;

  /**
   * Cuts a new stone in the shape of this glyph.
   *
   * Returns false when the platform cannot rasterise — the caller keeps
   * whatever it had rather than showing an empty frame.
   */
  cut(glyph: string): boolean {
    const raster = rasteriseGlyph(glyph, this.resolution);
    if (!raster) return false;

    this.currentRaster = raster;
    this.texture?.dispose();
    this.texture = new CanvasTexture(buildGemTexture(raster));
    // Mipmapped and anisotropic, like every canvas texture here — see
    // `textureQuality` for why that is not the default three shows you. It
    // matters most on this one: a distance field is the one kind of texture
    // that mipmaps *perfectly*, because the average of two distances is a
    // distance, so the bevel the shader recovers from it survives the whole
    // chain rather than softening down it.
    filterForARMovement(this.texture);
    this.material.uniforms['uMap']!.value = this.texture;
    this.glowMaterial.uniforms['uMap']!.value = this.texture;

    // The quad carries the whole canvas, but the glyph fills only part of it.
    // Sizing the quad to the requested height therefore makes the *letter* far
    // smaller than asked — and, worse, a different size from the dust, which is
    // fitted to the glyph's own bounding box. Scale the quad up by how much of
    // it the glyph actually occupies, then shift it so the glyph's centre lands
    // where the mesh is.
    const aspect = raster.width / raster.height;
    const height = Math.min(this.height, this.maxWidth / Math.max(aspect, 0.001));
    const quad = (height * raster.size) / raster.height;
    this.quad = quad;

    const midX = (raster.minX + raster.maxX) / 2;
    const midY = (raster.minY + raster.maxY) / 2;
    this.restX = -((midX - raster.size / 2) / raster.size) * quad;
    // Canvas Y grows downward; world Y grows up.
    this.restY = ((midY - raster.size / 2) / raster.size) * quad;
    this.applyPose();
    this.mesh.visible = true;
    return true;
  }

  /** Cuts the next stone from a different mineral. */
  setJewel(index: number): void {
    const jewel = JEWELS[((index % JEWELS.length) + JEWELS.length) % JEWELS.length]!;
    (this.material.uniforms['uCore']!.value as Color).setHex(jewel.core);
    (this.material.uniforms['uEdge']!.value as Color).setHex(jewel.edge);
    // The spill is the stone's own light, so it is the stone's own colour. A
    // violet letter throwing amber light would read as two objects.
    (this.glowMaterial.uniforms['uTint']!.value as Color).setHex(jewel.edge);
  }

  /**
   * How much can be seen through the stone: 0 is solid, 1 is barely there.
   *
   * Worth a dial rather than a constant, because it trades two things that
   * cannot both be maximised — a transparent stone looks like glass, and an
   * opaque one holds its shape against a busy camera image.
   */
  setTransparency(amount: number): void {
    this.material.uniforms['uGlass']!.value = Math.min(Math.max(amount, 0), 1);
  }

  show(seconds = 0.6): void {
    this.target = 1;
    this.fadeSeconds = seconds;
    // Each letter crystallises for itself. Without this reset the second stone
    // of a session is already fully formed before it is visible, and every
    // letter after the first simply fades in as it used to.
    this.forming = 0;
    // The uniform too, not just the field. The GPU reads the uniform, and a
    // frame can be drawn before the next update writes it — one frame of the
    // previous letter's finished stone, in the new letter's shape.
    this.material.uniforms['uForm']!.value = 0;
  }

  hide(seconds = 0.4): void {
    this.target = 0;
    this.fadeSeconds = seconds;
  }

  /**
   * How loudly the child is cheering, 0 to 1.
   *
   * The stone swells with it. This is the whole reason the effect works on a
   * child: a shout is not a command the game obeys once, it is a *dial* the
   * child holds — louder is bigger, quieter is smaller, immediately and
   * continuously. A button that toggles a size would teach nothing.
   */
  setExcitement(level: number): void {
    this.excitement = Math.min(Math.max(level, 0), 1);
  }

  /**
   * Sends the stone hopping, once.
   *
   * A clap is an instant, not a level, so it gets an impulse rather than a
   * target: the hop is thrown upward and falls back under its own weight. The
   * two inputs therefore feel different in the hand, which is the point of
   * having both.
   */
  /**
   * One turn about the upright, for a finger snap.
   *
   * The letter is **not** a billboard — it is fourteen quads stacked along its
   * own depth, and it keeps whatever heading the scene was placed at. Turning
   * it edge-on and round therefore shows the thickness it actually has. This
   * is the only moment in the game where a child sees the letter is a solid
   * thing rather than a picture standing up, and a snap — crisp, deliberate,
   * over in an instant — is the right gesture to ask for it with.
   *
   * Ignored while one is already running: a child snapping repeatedly should
   * see the turn finish, not a letter juddering between restarts.
   */
  /**
   * Lifts the letter and holds it there, for as long as the whistle lasts.
   *
   * A whistle is the one sound here that is both sustained *and* deliberate —
   * nobody whistles by accident — so it earns the one effect that persists
   * while you do it. Rising is the obvious reading of a rising tone, and it
   * leaves the hop and the turn alone to mean the two instants.
   *
   * It rides on top of the hop rather than replacing it, so a clap during a
   * whistle still reads as a clap.
   */
  hover(strength: number): void {
    this.hoverWanted = Math.min(1, Math.max(0, strength));
  }

  twirl(): void {
    if (this.spinLeft > 0) return;
    this.spinLeft = SPIN_SECONDS;
  }

  /**
   * Tips the letter over, for as long as the breath lasts.
   *
   * A level rather than an impulse, like the whistle and for the same reason:
   * a breath is something the child is *doing*, and harder should mean further
   * over, continuously. It rides alongside the hop, the lift and the swell —
   * nothing here writes a pose another effect owns.
   */
  lean(strength: number): void {
    this.leanWanted = Math.min(1, Math.max(0, strength));
  }

  /** How far over the letter is leaning, 0 to 1. For tests and the panel. */
  get shapeLean(): number {
    return this.leaning;
  }

  /** How far through a turn it is, 0 to 1. For tests and the tuning panel. */
  get spinProgress(): number {
    return this.spinLeft > 0 ? 1 - this.spinLeft / SPIN_SECONDS : 0;
  }

  /** How bright the room is. Clamped: the letter still has to be readable. */
  setRoomLight(intensity: number): void {
    const next = Math.min(Math.max(intensity, 0.5), 1.25);
    if (next === this.roomLight) return;
    this.roomLight = next;
    // Applied at once rather than on the next fade, or a letter already up
    // keeps the old room's light until it is replaced.
    this.material.uniforms['uOpacity']!.value = this.visibility * next;
  }

  /**
   * How much of the letter has crystallised: 0 while it is still dust, 1 solid.
   *
   * Read by the ground shadow, which has no other way to know. A thing that
   * acquires mass acquires a shadow, and a full-strength shadow under a letter
   * that is still half air is the kind of wrongness an eye catches without
   * being able to say what it caught.
   */
  get solidity(): number {
    return this.forming;
  }

  jump(strength = 1): void {
    // Taken rather than added, so hammering the button cannot fling the letter
    // off the desk — an excited child will hammer it.
    this.lift = Math.max(this.lift, 0);
    this.liftSpeed = Math.max(this.liftSpeed, JUMP_SPEED * Math.min(Math.max(strength, 0.2), 1.6));
  }

  /** How high the stone is hopping right now, for its shadow to follow. */
  /** How far a whistle is holding it up, for tests and the tuning panel. */
  get hoverHeight(): number {
    return this.hovering * HOVER_HEIGHT;
  }

  get liftHeight(): number {
    return this.lift;
  }

  /**
   * How swollen the stone **is**, not how swollen it was asked to be.
   *
   * The distinction matters: the shadow follows this number, and reporting the
   * target would make the shadow snap to full size while the stone above it was
   * still easing there — the one thing a shadow must never do.
   */
  get swell(): number {
    return 1 + this.shownExcitement * EXCITEMENT_GROWTH;
  }

  update(delta: number): void {
    this.clock += delta;
    this.material.uniforms['uTime']!.value = this.clock;

    // The hop: thrown up, pulled down, and stopped dead at the ground rather
    // than bouncing — a letter that bounces reads as rubber, not stone.
    if (this.lift > 0 || this.liftSpeed > 0) {
      this.liftSpeed -= GRAVITY * delta;
      this.lift += this.liftSpeed * delta;
      if (this.lift <= 0) {
        this.lift = 0;
        this.liftSpeed = 0;
      }
    }

    if (this.spinLeft > 0) {
      this.spinLeft = Math.max(0, this.spinLeft - delta);
      const through = 1 - this.spinLeft / SPIN_SECONDS;
      // Eased at both ends. A turn at a constant rate reads as a mechanism;
      // one that starts fast and settles reads as something that was flicked.
      const eased = through * through * (3 - 2 * through);
      this.mesh.rotation.y = eased * Math.PI * 2;
      if (this.spinLeft === 0) this.mesh.rotation.y = 0;
    }

    // Chased, not snapped to, for the same reason the swell is: a whistle
    // that wavers must not make the letter stutter.
    const hoverChase = 1 - Math.exp(-HOVER_CHASE * delta);
    this.hovering += (this.hoverWanted - this.hovering) * hoverChase;

    // The lean, on its own axis so it cannot be confused with the lift, and
    // with its own asymmetric chase so letting go reads as recovery.
    const leanRate = this.leanWanted > this.leaning ? LEAN_CHASE : LEAN_RECOVER;
    this.leaning += (this.leanWanted - this.leaning) * (1 - Math.exp(-leanRate * delta));
    this.mesh.rotation.z = -this.leaning * LEAN_ANGLE;

    // Excitement is chased rather than snapped to, so a voice that flutters
    // does not make the letter flicker.
    const chase = Math.min(delta * EXCITEMENT_CHASE, 1);
    this.shownExcitement += (this.excitement - this.shownExcitement) * chase;
    this.applyPose();

    // Runs whether or not the fade is still going: the forming is shorter than
    // the fade on purpose, so it has to be able to finish on its own.
    if (this.target > 0 && this.forming < 1) {
      this.forming = Math.min(1, this.forming + delta / CRYSTALLISE);
      this.material.uniforms['uForm']!.value = this.forming;
    }

    if (this.visibility !== this.target) {
      const step = delta / Math.max(this.fadeSeconds, 0.01);
      const difference = this.target - this.visibility;
      this.visibility =
        Math.abs(difference) <= step ? this.target : this.visibility + Math.sign(difference) * step;
      this.material.uniforms['uOpacity']!.value = this.visibility * this.roomLight;
      this.mesh.visible = this.visibility > 0.002;
    }

    // Faded with the stone, and dimmed by the room for the same reason the
    // stone is: light thrown into a dim bedroom by an object that is itself
    // dim is the contradiction an eye catches first.
    //
    // **Fades out as the letter finishes, rather than rising with it.** A
    // spreading glow in the air behind a thing is the clearest statement a
    // renderer can make that the thing is made of light, and over a camera feed
    // it reads as a projection however well the surface is shaded. So it
    // belongs to the arrival: the letter flares as it crystallises and then
    // settles into an object that lights nothing, which is what objects in a
    // room do. Reported as «لا زال يتحول لشيء كأنه وهج ضوئي».
    //
    // Written every frame, outside the fade. It used to live inside it, which
    // was right while it only tracked the fade — but it tracks the forming now,
    // and the forming finishes *after* the fade does. Left in there it froze at
    // whatever brightness it had reached when the letter finished appearing,
    // and the settled letter kept a halo for good.
    this.glowMaterial.uniforms['uOpacity']!.value =
      this.visibility * this.roomLight * (1 - this.forming);
    this.glow.visible = this.mesh.visible;
  }

  /** Puts the mesh where its size and its hop say it should be. */
  private applyPose(): void {
    const grown = this.quad * (1 + this.shownExcitement * EXCITEMENT_GROWTH);
    this.mesh.scale.set(grown, grown, 1);
    // The rest offset centres the glyph on the mesh, and it scales with it or
    // the letter drifts sideways as it grows.
    const ratio = this.quad > 0 ? grown / this.quad : 1;
    // The hop and the whistle **add**. A clap during a whistle should still
    // read as a clap, not be swallowed by whichever effect wrote the position
    // last.
    const raised = this.lift + this.hovering * HOVER_HEIGHT;
    this.mesh.position.set(this.restX * ratio, this.restY * ratio + raised, 0);
    // The spill follows the stone exactly, only wider, and sits a few
    // millimetres behind it so the two never fight for the same pixel while
    // the child walks round the desk.
    const spread = grown * GLOW_SPREAD;
    this.glow.scale.set(spread, spread, 1);
    this.glow.position.set(this.restX * ratio, this.restY * ratio + raised, -0.004);
    // The shader offsets in the mesh's own space, which the scale above then
    // multiplies. Divided out so the depth stays the metres it claims to be
    // however swollen the stone is.
    this.material.uniforms['uThickness']!.value = grown > 0 ? (this.height * GEM_DEPTH) / grown : 0;
  }

  dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.glowGeometry.dispose();
    this.glowMaterial.dispose();
    this.texture?.dispose();
    this.object3D.removeFromParent();
  }
}

/** Where the gem's mesh lives, for anything that needs to sit beside it. */
export function gemObject(gem: GlyphGem): Object3D {
  return gem.object3D;
}

/**
 * Packs the glyph and its distance field into one texture.
 *
 * Red carries coverage — the silhouette — and green carries distance from the
 * edge, normalised. Two channels, one lookup, and the shader can shade a solid
 * from a picture of one.
 */
function buildGemTexture(raster: GlyphRaster): HTMLCanvasElement {
  const { canvas, alpha, size } = raster;
  const distance = distanceField(alpha, size);

  let deepest = 1;
  for (const value of distance) deepest = Math.max(deepest, value);

  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const image = context.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    // **Coverage, not a yes-or-no.** The browser already anti-aliased this
    // glyph when it drew it; rounding that to 0 or 255 throws the only edge
    // information there is away, and the shader is then left choosing between a
    // jagged cut and a mushy fade. Keeping the fractional coverage gives it a
    // crisp edge and a smooth one at the same time.
    const coverage = Math.round(Math.min(alpha[i] as number, 1) * 255);
    image.data[i * 4] = coverage;
    image.data[i * 4 + 1] = Math.round(((distance[i] as number) / deepest) * 255);
    image.data[i * 4 + 2] = 0;
    image.data[i * 4 + 3] = coverage;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/**
 * Distance from the nearest edge, for every pixel inside the glyph.
 *
 * Two sweeps of a chamfer transform — forward then backward — which is a good
 * enough approximation of a true euclidean distance and costs two passes rather
 * than a search per pixel. The result is the thickness the shader pretends the
 * stone has.
 */
function distanceField(alpha: Float32Array, size: number): Float32Array {
  const far = size * 2;
  const distance = new Float32Array(size * size);
  for (let i = 0; i < distance.length; i++) {
    distance[i] = (alpha[i] as number) > 0.5 ? far : 0;
  }

  const at = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= size || y >= size ? 0 : (distance[y * size + x] as number);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      if ((distance[index] as number) === 0) continue;
      distance[index] = Math.min(
        distance[index] as number,
        at(x - 1, y) + 1,
        at(x, y - 1) + 1,
        at(x - 1, y - 1) + 1.414,
        at(x + 1, y - 1) + 1.414,
      );
    }
  }
  for (let y = size - 1; y >= 0; y--) {
    for (let x = size - 1; x >= 0; x--) {
      const index = y * size + x;
      if ((distance[index] as number) === 0) continue;
      distance[index] = Math.min(
        distance[index] as number,
        at(x + 1, y) + 1,
        at(x, y + 1) + 1,
        at(x + 1, y + 1) + 1.414,
        at(x - 1, y + 1) + 1.414,
      );
    }
  }
  return distance;
}

/**
 * The light the stone throws into the air around it.
 *
 * Two parts added together, because one alone fails in a way the other does
 * not:
 *
 *  - A **shaped halo**, from thirteen taps of the glyph's own coverage. This
 *    is what ties the light to the letter: an alif glows like an alif, and a
 *    child who moves the phone sees the glow turn with the stroke.
 *  - A **broad falloff** from the centre. The halo alone is tight against the
 *    silhouette and reads as a thicker letter rather than as light; the wash
 *    is what puts the light in the air between the letter and the desk.
 *
 * Taps rather than a mip level. three transpiles these sources to GLSL ES 3.00
 * and the explicit-level sampling functions are not reliably reachable the
 * same way across drivers, and a glow that is simply missing on one phone is
 * worse than one that costs twelve lookups on all of them.
 */
const GLOW_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GLOW_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform float uOpacity;
  uniform float uSpread;
  uniform float uAmount;

  varying vec2 vUv;

  void main() {
    // This quad is uSpread times the stone's, so its own uv has to be mapped
    // back onto the texture the stone samples. Outside 0..1 the texture clamps
    // to its border, which the raster leaves empty — so the halo falls to
    // nothing of its own accord and the quad has no visible edge.
    vec2 base = (vUv - 0.5) * uSpread + 0.5;

    float acc = texture2D(uMap, base).r * 1.4;
    float weight = 1.4;
    for (int ring = 1; ring <= 2; ring++) {
      float radius = float(ring) * 0.045;
      float ringWeight = 1.0 / float(ring);
      for (int spoke = 0; spoke < 6; spoke++) {
        float angle = (float(spoke) + float(ring) * 0.5) * 1.0472;
        vec2 at = base + vec2(cos(angle), sin(angle)) * radius;
        acc += texture2D(uMap, at).r * ringWeight;
        weight += ringWeight;
      }
    }
    // Raised to a fractional power so the halo spreads instead of hugging the
    // stroke: a blur of a hard silhouette is still mostly hard.
    float halo = pow(acc / weight, 0.6);

    // The wash. Measured in this quad's own space, so it reaches nothing
    // exactly where the quad ends whatever size the letter is.
    vec2 fromCentre = (vUv - 0.5) * 2.0;
    float wash = exp(-dot(fromCentre, fromCentre) * 3.1);

    float light = halo * 0.62 + wash * 0.26;
    if (light < 0.002) discard;

    // Deliberately kept under the stone's own brightness. This is the air
    // around a bright thing, not a second bright thing.
    gl_FragColor = vec4(uTint * light * 0.9, light * uOpacity * uAmount);
  }
`;

const GEM_VERTEX_SHADER = /* glsl */ `
  attribute float aLayer;
  uniform float uThickness;

  varying vec2 vUv;
  varying float vLayer;
  /** Where this fragment is relative to the camera, for a real highlight. */
  varying vec3 vView;

  void main() {
    vUv = uv;
    vLayer = aLayer;
    // Pushed backwards along the quad's own normal, which is local -Z. The
    // stack of these is what gives the stone a side to catch light on.
    vec3 placed = position - vec3(0.0, 0.0, aLayer * uThickness);
    vec4 seen = modelViewMatrix * vec4(placed, 1.0);
    vView = seen.xyz;
    gl_Position = projectionMatrix * seen;
  }
`;

const GEM_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uThickness;
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform float uOpacity;
  uniform float uGlass;
  uniform float uTime;
  uniform float uForm;

  varying vec2 vUv;
  varying float vLayer;
  varying vec3 vView;

  void main() {
    vec4 packed = texture2D(uMap, vUv);
    float coverage = packed.r;

    // The silhouette, anti-aliased against however many screen pixels this
    // texel happens to cover. Screen-space derivatives are what keep the edge
    // clean when the child leans in close, where a fixed threshold turns to
    // stair steps.
    float softness = fwidth(coverage) * 0.8 + 0.002;
    float edgeMask = smoothstep(0.5 - softness, 0.5 + softness, coverage);
    if (edgeMask < 0.01) discard;

    float thickness = packed.g;

    // ---- crystallising ------------------------------------------------------
    //
    // The solid grows outward from its own thick core rather than appearing all
    // at once. The distance field already says where the stone is thick, so the
    // front is nothing but a falling threshold on it: at uForm 0 nothing is
    // past the front, at 1 everything is.
    //
    // The front must finish a whole band *below* zero, not a little below it.
    // At -0.04 with a band of 0.1 the ramp still straddled zero, so every texel
    // thinner than 0.06 — the anti-aliased rim and every stroke tip and serif,
    // which is to say the letter's whole outline — stayed permanently part
    // formed. The letter never became fully opaque and read as faded with its
    // features washed out, which is exactly what it was reported as.
    float front = mix(1.15, -0.3, uForm);
    float band = 0.14;
    float grown = smoothstep(front, front + band, thickness);
    if (grown < 0.01) discard;
    edgeMask *= grown;

    // The gradient of the thickness field is the direction the surface turns —
    // a bevel recovered from a flat picture. Sampled a texel or so away, which
    // is wide enough to be stable and tight enough to stay on the bevel.
    // Named texel, not step: GLSL has a builtin called step() and a local of
    // that name shadows it.
    //
    // Computed *before* the wall branch, because the wall needs it too. The
    // gradient on a glyph points straight out of the stroke, which is the very
    // direction the extruded side faces — so it is the one thing that tells
    // the side walls which of them are turned towards the light.
    float texel = 0.006;
    float dx = texture2D(uMap, vUv + vec2(texel, 0.0)).g - texture2D(uMap, vUv - vec2(texel, 0.0)).g;
    float dy = texture2D(uMap, vUv + vec2(0.0, texel)).g - texture2D(uMap, vUv - vec2(0.0, texel)).g;
    vec3 normal = normalize(vec3(-dx * 6.0, -dy * 6.0, 0.55));

    vec3 light = normalize(vec3(-0.35, 0.6, 0.72));
    float facing = max(dot(normal, light), 0.0);
    float away = max(-dot(normal, light), 0.0);

    // ---- the extruded side --------------------------------------------------
    // Everything behind the front face is the *inside* of the stone: no bevel,
    // no glint, no rim, just the core colour going dark with depth. Running the
    // front face's shading on every layer lit the inside of the shape like an
    // outside, and the stone read as a stack of cards rather than as one solid.
    //
    // But not flat. Fourteen layers of real extrusion were being shaded by
    // depth alone, so every side of the letter was the same brightness and the
    // thickness was invisible — a letter cannot look raised when all four sides
    // of a stroke are lit identically. Now the walls turned towards the light
    // are bright and the ones turned away are dark, which is the whole of why
    // a raised letter looks raised.
    if (vLayer > 0.001) {
      vec3 wall = uCore * (0.62 - vLayer * 0.4) * (0.5 + facing * 1.05);
      gl_FragColor = vec4(wall, edgeMask * uOpacity);
      return;
    }

    // ---- matter, not light --------------------------------------------------
    //
    // **Reported twice as «شيء كأنه وهج ضوئي وليس شيء بارز», and the code said
    // so plainly.** Every term here added light: a fresnel rim, a travelling
    // glint, a specular, and an inner glow standing for light bouncing around
    // inside the stone, over a part-transparent body with a spreading halo
    // behind it. Additive light on a transparent body *is* a hologram — that
    // is what the word describes — and no amount of bevel shaping was going to
    // argue the eye out of it, because the eye was reading the material.
    //
    // A real object in a real room is the opposite: it has a colour, that
    // colour is *multiplied down* by how much light reaches each part of it,
    // and the side away from the light goes dark. So the front face is now a
    // lit surface. The glassy terms still exist, but they belong to the moment
    // of forming and are faded out by uForm as the letter finishes — the magic
    // happens while it arrives, and what it leaves behind is a thing.
    vec3 albedo = mix(uEdge, uCore, smoothstep(0.0, 0.55, thickness));

    // A rim that catches the light all round the silhouette.
    float rim = pow(1.0 - smoothstep(0.0, 0.32, thickness), 2.0);

    // A polished bevel: a bright band a little way inside the outline, the way
    // a cut edge catches light. This is what separates a stone from a sticker —
    // the outline stops being where the colour ends and becomes a surface that
    // turns.
    float bevel = smoothstep(0.0, 0.09, thickness) * (1.0 - smoothstep(0.09, 0.26, thickness));

    // **Directional, not a ring.** The same band added evenly all the way round
    // is an outline, and an outline is what a sticker has. Lit on the side that
    // turns towards the lamp and shaded on the side that turns away, the band
    // becomes an edge with a top and a bottom — which is what the eye reads as
    // something standing up off the surface. Asked for as «أريد عند الإجابة عن
    // الحرف أن الحرف يصبح شيء بارز وواضح», after a dark ring all round read as
    // a shadow drawn on the letter rather than as relief.
    //
    // Diffuse, with an ambient floor so the dark side stays a letter rather
    // than a hole. This replaces a colour *= 0.82 + facing * 0.55 that could
    // only ever dim the letter to four fifths — far too narrow a range for a
    // surface to look lit at all.
    vec3 colour = albedo * (0.3 + facing * 0.85);
    colour += mix(uEdge, vec3(1.0), 0.45) * bevel * facing * 1.05;
    colour *= 1.0 - bevel * away * 0.55;

    // One travelling glint, so the stone is never flat while the child stands
    // still. This one is on a clock and belongs to the stone.
    float sweep = sin((vUv.x + vUv.y) * 6.0 - uTime * 1.1);
    float glint = pow(max(sweep, 0.0), 18.0) * (0.35 + thickness);

    // ---- and one that belongs to the room -----------------------------------
    //
    // **The specular here used to be pow(facing, 24.0), which never moved.**
    // Its light direction is fixed in the quad's own space, so the highlight
    // sat in exactly the same place on the letter from every side of the desk —
    // and a bright spot painted at a fixed spot on a surface is the definition
    // of a decal. It is also the one cue AR hands you for free: a child holding
    // a phone is a moving viewpoint, constantly.
    //
    // So this is a real half-vector, in view space, against a light that rides
    // with the camera and is offset above and to the side of it. A headlight
    // rather than a guessed sun, because the one thing AR does not tell us is
    // where the room's light actually is — and a highlight that answers to the
    // viewer is right about the geometry even when it is wrong about the lamp.
    vec3 surface = normalize(normalMatrix * normal);
    vec3 toEye = normalize(-vView);
    vec3 lamp = normalize(toEye + vec3(-0.38, 0.52, 0.0));
    // Named halfway, not half: GLSL ES reserves half for a future type, and a
    // shader that uses it fails to compile while three logs the failure and
    // carries on drawing nothing at all.
    vec3 halfway = normalize(lamp + toEye);
    float shine = pow(max(dot(surface, halfway), 0.0), 42.0);

    // **Only where the surface actually turns.** Inside a stroke the distance
    // field is flat, so the recovered normal is (0, 0, 1), the quad faces the
    // child, and the half-vector lines up with it: the highlight saturated and
    // added a flat white veil over the entire letter, flattening the core-to-
    // edge gradient, the bevel and the rim together. A highlight belongs on the
    // part of a surface that is tilting; on a glyph that is the bevel alone.
    float turn = clamp(length(vec2(dx, dy)) * 7.0, 0.0, 1.0);
    colour += vec3(1.0) * shine * turn * 0.5;

    // The crystallisation front itself: a bright seam at the growing boundary,
    // doing what the heat of forming would do. It exists only while forming,
    // so a settled stone pays nothing for it.
    float forming = 1.0 - uForm;
    float seam = exp(-pow((thickness - front) / band, 2.0) * 2.4) * forming;

    // ---- everything above that is made of light, gathered in one place ------
    //
    // The fresnel rim, the travelling glint, the inner bounce and the forming
    // seam. All of it is added rather than reflected, which is what a glowing
    // thing does and a solid thing does not, so all of it is multiplied by how
    // much of the letter is still arriving. A finished letter pays nothing for
    // any of it and keeps none of it.
    vec3 spark = uEdge * rim * 0.85
      + vec3(1.0) * glint * 0.5
      + uCore * (0.3 + thickness * 0.4)
      + mix(uEdge, vec3(1.0), 0.55) * seam * 2.1;
    colour += spark * forming;

    // Glass thins in the middle, not at the rim: the edges of a real stone are
    // where it is least see-through, because you are looking through more of it.
    //
    // And it stops being glass once it is finished. A body you can see the
    // camera image through is the other half of why this read as a projection:
    // whatever the shading does, something you can see through is not something
    // sitting on the table. Opaque at uForm 1.
    float body = mix(1.0, 0.35 + rim * 0.5 + bevel * 0.4, uGlass * forming);
    gl_FragColor = vec4(colour, edgeMask * body * uOpacity);
  }
`;
