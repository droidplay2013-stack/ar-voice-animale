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
import { LETTER_HEIGHT, LETTER_MAX_WIDTH } from './letterSize';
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
 * How far the letter flattens when it lands, and how fast it recovers.
 *
 * A clap is a slap, so its answer ends in one: up, down, and a squash.
 */
const SQUASH = 0.28;
const SQUASH_SECONDS = 0.32;
/**
 * The tongue's answer: a spin like a top's, one turn for each of the two clicks.
 *
 * Long enough that the letter's depth goes by seen, which is the reason for
 * turning it at all.
 */
const SPIN_SECONDS = 1.1;
const SPIN_TURNS = 2;
/**
 * A whistle is a tune, so the letter dances to it and runs through colours.
 *
 * It used to lift the letter and hold it up, which beside the clap's hop was the
 * same thing twice — «التصفير والتصفيق والفرقعة تقريبا يفعلان نفس الشي». Now no
 * two of the five share a movement: a shout grows it, a clap jumps it, the
 * tongue spins it, a breath tips it, and a whistle sways it from side to side in
 * a slow figure of eight while its colour changes.
 */
const DANCE_SIDE = 0.045;
const DANCE_RISE = 0.012;
/** Sways per second, and colours per second. */
const DANCE_PACE = 0.9;
const DANCE_COLOURS = 1.6;
/** How fast it takes up the tune and lets it go, per second. */
const DANCE_CHASE = 5;
/** The size the letter arrives at before it opens out to its own. */
const ARRIVE_FROM = 0.55;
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
 * click's turn instead.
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

/** Reused while the colours change, so a dance allocates nothing. */
const MIXED = new Color();
const NEXT = new Color();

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
  /**
   * What the sizes panel's «حجم الحروف» multiplies the height by.
   *
   * **The dial reached the dust and never the stone.** The dust's letter is
   * what the child sees *while being asked*; the stone is what they see for
   * the rest of the round, and it is the one they called too big. Its height
   * was fixed in this file with no way in from outside, so the dial moved a
   * letter that was already gone and left the letter on screen untouched —
   * «لا زال حجم الحرف لا يتغير».
   */
  private heightScale = 1;
  private readonly maxWidth: number;
  private readonly resolution: number;
  private visibility = 0;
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

  /** Seconds left of the click's turn. */
  private spinLeft = 0;
  /** How hard the whistle wants it to dance, how hard it is, and where in the tune. */
  private danceWanted = 0;
  private dancing = 0;
  private danceClock = 0;
  private jewel = 0;
  private readonly core = new Color(JEWELS[0]!.core);
  private readonly edge = new Color(JEWELS[0]!.edge);
  /** Seconds left of the squash on landing. */
  private squashLeft = 0;
  private leanWanted = 0;
  private leaning = 0;
  private lift = 0;
  private liftSpeed = 0;
  private target = 0;
  private fadeSeconds = 0.6;
  private clock = 0;

  constructor(options: GlyphGemOptions = {}) {
    this.height = options.height ?? LETTER_HEIGHT;
    this.maxWidth = options.maxWidth ?? LETTER_MAX_WIDTH;
    this.core.setHex(options.core ?? JEWELS[0]!.core);
    this.edge.setHex(options.edge ?? JEWELS[0]!.edge);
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
      },
      vertexShader: GEM_VERTEX_SHADER,
      fragmentShader: GEM_FRAGMENT_SHADER,
      transparent: true,
      // Seen from both sides: a child walking round the desk must not find the
      // letter has vanished because they crossed its plane.
      side: DoubleSide,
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

    this.fitTo(raster);
    this.mesh.visible = true;
    return true;
  }

  /**
   * Sizes and centres the quad for a raster already cut.
   *
   * Its own method so the dial can re-run it. Re-rasterising to change a size
   * would redraw a 256-pixel distance field on every slider frame; the raster
   * is the glyph's *shape*, which a size does not change.
   *
   * The quad carries the whole canvas, but the glyph fills only part of it.
   * Sizing the quad to the requested height therefore makes the *letter* far
   * smaller than asked — and, worse, a different size from the dust, which is
   * fitted to the glyph's own bounding box. So the quad is scaled up by how
   * much of it the glyph actually occupies, then shifted so the glyph's centre
   * lands where the mesh is.
   */
  private fitTo(raster: GlyphRaster): void {
    const aspect = raster.width / raster.height;
    // The width ceiling is scaled too. Left alone it would quietly cancel the
    // dial for a wide letter — a child turning the dial up would watch ا grow
    // and م stand still.
    const wanted = this.height * this.heightScale;
    const ceiling = (this.maxWidth * this.heightScale) / Math.max(aspect, 0.001);
    const height = Math.min(wanted, ceiling);
    const quad = (height * raster.size) / raster.height;
    this.quad = quad;

    const midX = (raster.minX + raster.maxX) / 2;
    const midY = (raster.minY + raster.maxY) / 2;
    this.restX = -((midX - raster.size / 2) / raster.size) * quad;
    // Canvas Y grows downward; world Y grows up.
    this.restY = ((midY - raster.size / 2) / raster.size) * quad;
    this.applyPose();
  }

  /**
   * Resizes the stone, live, from the sizes panel.
   *
   * Takes effect on a letter already on screen — the whole point of a dial —
   * and is remembered for the next one, so a size chosen during one round is
   * still the size in the next.
   */
  setHeightScale(scale: number): void {
    const wanted = Math.max(0.1, scale);
    if (this.heightScale === wanted) return;
    this.heightScale = wanted;
    if (this.currentRaster) this.fitTo(this.currentRaster);
  }

  /** Cuts the next stone from a different mineral. */
  setJewel(index: number): void {
    this.jewel = ((index % JEWELS.length) + JEWELS.length) % JEWELS.length;
    const jewel = JEWELS[this.jewel]!;
    this.core.setHex(jewel.core);
    this.edge.setHex(jewel.edge);
    this.paint();
  }

  /** The stone's own colour, carried towards the next jewels while it dances. */
  private paint(): void {
    const core = (this.material.uniforms['uCore']!.value as Color).copy(this.core);
    const edge = (this.material.uniforms['uEdge']!.value as Color).copy(this.edge);
    if (this.dancing > 0) {
      const along = this.danceClock * DANCE_COLOURS;
      const from = JEWELS[(this.jewel + Math.floor(along)) % JEWELS.length]!;
      const to = JEWELS[(this.jewel + Math.floor(along) + 1) % JEWELS.length]!;
      const part = along % 1;
      core.lerp(MIXED.setHex(from.core).lerp(NEXT.setHex(to.core), part), this.dancing);
      edge.lerp(MIXED.setHex(from.edge).lerp(NEXT.setHex(to.edge), part), this.dancing);
    }
    // The spill is the stone's own light, so it is the stone's own colour. A
    // violet letter throwing amber light would read as two objects.
    (this.glowMaterial.uniforms['uTint']!.value as Color).copy(edge);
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
   * A spin about the upright, for the tongue clicked twice.
   *
   * The letter is **not** a billboard — it is fourteen quads stacked along its
   * own depth, and it keeps whatever heading the scene was placed at. Turning
   * it edge-on and round therefore shows the thickness it actually has. This
   * is the only moment in the game where a child sees the letter is a solid
   * thing rather than a picture standing up, and a click — crisp, deliberate,
   * over in an instant — is the right gesture to ask for it with.
   *
   * Ignored while one is already running: a child clicking repeatedly should
   * see the turn finish, not a letter juddering between restarts.
   */
  /**
   * Dances the letter from side to side, for as long as the whistle lasts.
   *
   * It rides on top of the hop rather than replacing it, so a clap during a
   * whistle still reads as a clap. See `DANCE_SIDE`.
   */
  dance(strength: number): void {
    this.danceWanted = Math.min(1, Math.max(0, strength));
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
   * How much of the stone is there, 0 to 1: its fade, read from outside.
   *
   * For the ground shadow, which has no other way to know. A shadow is cast by
   * something solid, and a full-strength patch under a stone that is still
   * half-arrived is a shadow cast by air — the kind of wrongness an eye catches
   * without being able to say what it caught.
   */
  get solidity(): number {
    return this.visibility;
  }

  jump(strength = 1): void {
    // Taken rather than added, so hammering the button cannot fling the letter
    // off the desk — an excited child will hammer it.
    this.lift = Math.max(this.lift, 0);
    this.liftSpeed = Math.max(this.liftSpeed, JUMP_SPEED * Math.min(Math.max(strength, 0.2), 1.6));
  }

  /** How much it is dancing to a whistle, 0 to 1. For tests and the panel. */
  get danceAmount(): number {
    return this.dancing;
  }

  /** How far to the side the dance has carried it, for its shadow to follow. */
  get sway(): number {
    return this.dancing * Math.sin(this.danceClock * DANCE_PACE * Math.PI * 2) * DANCE_SIDE;
  }

  /** How high the stone is hopping right now, for its shadow to follow. */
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

    // The hop: thrown up, pulled down, and landing with a squash.
    this.squashLeft = Math.max(0, this.squashLeft - delta);
    if (this.lift > 0 || this.liftSpeed > 0) {
      this.liftSpeed -= GRAVITY * delta;
      this.lift += this.liftSpeed * delta;
      if (this.lift <= 0) {
        this.lift = 0;
        this.liftSpeed = 0;
        this.squashLeft = SQUASH_SECONDS;
      }
    }

    if (this.spinLeft > 0) {
      this.spinLeft = Math.max(0, this.spinLeft - delta);
      const through = 1 - this.spinLeft / SPIN_SECONDS;
      // Eased at both ends. A turn at a constant rate reads as a mechanism;
      // one that starts fast and settles reads as something that was flicked.
      const eased = through * through * (3 - 2 * through);
      this.mesh.rotation.y = eased * Math.PI * 2 * SPIN_TURNS;
      if (this.spinLeft === 0) this.mesh.rotation.y = 0;
    }

    // Chased, not snapped to, for the same reason the swell is: a whistle
    // that wavers must not make the letter stutter.
    const danceChase = 1 - Math.exp(-DANCE_CHASE * delta);
    const danced = this.dancing > 0;
    this.dancing += (this.danceWanted - this.dancing) * danceChase;
    if (this.danceWanted === 0 && this.dancing < 0.002) this.dancing = 0;
    // From the middle each time, so a new whistle never starts with a jolt.
    this.danceClock = this.dancing > 0 ? this.danceClock + delta : 0;
    if (danced || this.dancing > 0) this.paint();

    // The lean, on its own axis so it cannot be confused with the dance, and
    // with its own asymmetric chase so letting go reads as recovery.
    const leanRate = this.leanWanted > this.leaning ? LEAN_CHASE : LEAN_RECOVER;
    this.leaning += (this.leanWanted - this.leaning) * (1 - Math.exp(-leanRate * delta));
    this.mesh.rotation.z = -this.leaning * LEAN_ANGLE;

    // Excitement is chased rather than snapped to, so a voice that flutters
    // does not make the letter flicker.
    const chase = Math.min(delta * EXCITEMENT_CHASE, 1);
    this.shownExcitement += (this.excitement - this.shownExcitement) * chase;

    if (this.visibility !== this.target) {
      const step = delta / Math.max(this.fadeSeconds, 0.01);
      const difference = this.target - this.visibility;
      this.visibility =
        Math.abs(difference) <= step ? this.target : this.visibility + Math.sign(difference) * step;
      this.material.uniforms['uOpacity']!.value = this.visibility * this.roomLight;
      this.mesh.visible = this.visibility > 0.002;
      // Faded with the stone, and dimmed by the room for the same reason the
      // stone is: light thrown into a dim bedroom by an object that is itself
      // dim is the contradiction an eye catches first.
      this.glowMaterial.uniforms['uOpacity']!.value = this.visibility * this.roomLight;
      this.glow.visible = this.mesh.visible;
    }
    this.applyPose();
  }

  /** Puts the mesh where its size and its hop say it should be. */
  private applyPose(): void {
    // It opens out as it fades in, quickly and then settling, so it arrives
    // rather than being switched on. A stone not yet shown keeps its true size.
    const arriving = this.visibility > 0 ? 1 - (1 - this.visibility) ** 3 : 1;
    const arrived = ARRIVE_FROM + (1 - ARRIVE_FROM) * arriving;
    const grown = this.quad * (1 + this.shownExcitement * EXCITEMENT_GROWTH) * arrived;
    // Flat and wide for a moment after a landing.
    const squash = Math.sin((this.squashLeft / SQUASH_SECONDS) * Math.PI) * SQUASH;
    this.mesh.scale.set(grown * (1 + squash * 0.6), grown * (1 - squash), 1);
    // The rest offset centres the glyph on the mesh, and it scales with it or
    // the letter drifts sideways as it grows.
    const ratio = this.quad > 0 ? grown / this.quad : 1;
    // The hop and the dance **add**. A clap during a whistle should still
    // read as a clap, not be swallowed by whichever effect wrote the position
    // last.
    const tune = this.danceClock * DANCE_PACE * Math.PI * 2;
    // The squash is against the table, so the letter's foot stays where it was.
    const raised =
      this.lift + this.dancing * Math.sin(tune * 2) * DANCE_RISE - squash * this.height * 0.5;
    const aside = this.restX * ratio + this.sway;
    this.mesh.position.set(aside, this.restY * ratio + raised, 0);
    // The spill follows the stone exactly, only wider, and sits a few
    // millimetres behind it so the two never fight for the same pixel while
    // the child walks round the desk.
    const spread = grown * GLOW_SPREAD;
    this.glow.scale.set(spread, spread, 1);
    this.glow.position.set(aside, this.restY * ratio + raised, -0.004);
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

    // **A spiral, not two rings.** Twelve taps on two circles are twelve
    // displaced copies of the letter, and at radii near a stroke's own width
    // they do not merge: they read as a rosette of glowing ghosts around the
    // stone — «٣ ظلال متوهجة». Sixteen taps on a golden-angle spiral never
    // repeat an angle and spread over every radius out to the edge, so what
    // comes back is light rather than copies, for three more lookups.
    float acc = texture2D(uMap, base).r * 1.4;
    float weight = 1.4;
    for (int i = 0; i < 16; i++) {
      float k = (float(i) + 0.5) / 16.0;
      // sqrt, so the taps are spread evenly over the area and not bunched at
      // the middle, and a falling weight so the far ones only soften the edge.
      float radius = 0.13 * sqrt(k);
      float angle = float(i) * 2.3999632;
      float w = exp(-k * 2.2);
      acc += texture2D(uMap, base + vec2(cos(angle), sin(angle)) * radius).r * w;
      weight += w;
    }
    // Close to linear now. The old 0.6 lifted the faint taps until each ghost
    // was a visible thing of its own; a smooth blur needs no such rescue.
    float halo = pow(acc / weight, 0.85);

    // The wash. Measured in this quad's own space, so it reaches nothing
    // exactly where the quad ends whatever size the letter is.
    vec2 fromCentre = (vUv - 0.5) * 2.0;
    float wash = exp(-dot(fromCentre, fromCentre) * 3.1);

    // Halved. A solid object in a room throws a little light; it is not a
    // lamp. What was here lit the air brightly enough that the letter read as
    // a neon tube — the thing the stone was built to stop being.
    float light = halo * 0.34 + wash * 0.18;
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

  void main() {
    vUv = uv;
    vLayer = aLayer;
    // Pushed backwards along the quad's own normal, which is local -Z. The
    // stack of these is what gives the stone a side to catch light on.
    vec3 placed = position - vec3(0.0, 0.0, aLayer * uThickness);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(placed, 1.0);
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

  varying vec2 vUv;
  varying float vLayer;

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

    // The gradient of the thickness field is the direction the surface turns —
    // a bevel recovered from a flat picture. Sampled a texel or so away, which
    // is wide enough to be stable and tight enough to stay on the bevel.
    // Named texel, not step: GLSL has a builtin called step() and a local of
    // that name shadows it.
    //
    // Computed *before* the wall branch, because the wall wants it too. On a
    // glyph this gradient points straight out of the stroke, which is the very
    // direction an extruded side faces — so it is the one thing in the shader
    // that can tell those sides which of them are turned towards the light.
    float texel = 0.006;
    float dx = texture2D(uMap, vUv + vec2(texel, 0.0)).g - texture2D(uMap, vUv - vec2(texel, 0.0)).g;
    float dy = texture2D(uMap, vUv + vec2(0.0, texel)).g - texture2D(uMap, vUv - vec2(0.0, texel)).g;
    vec3 normal = normalize(vec3(-dx * 6.0, -dy * 6.0, 0.55));

    vec3 light = normalize(vec3(-0.35, 0.6, 0.72));
    float facing = max(dot(normal, light), 0.0);

    // ---- the extruded side --------------------------------------------------
    // Everything behind the front face is the *inside* of the stone: no bevel,
    // no glint, no rim, just the core colour going dark with depth. Running the
    // front face's shading on every layer lit the inside of the shape like an
    // outside, and the stone read as a stack of cards rather than as one solid.
    //
    // Dark with depth, **and** with which way it faces. Shaded by depth alone,
    // all four sides of a stroke came out the same brightness, so fourteen
    // layers of real extrusion added parallax and no visible thickness — a cut
    // stone whose sides are uniformly lit is a cut stone you cannot see the cut
    // of. The sides turned towards the light are bright now and the ones turned
    // away are dark, which is the whole of why a solid looks solid.
    if (vLayer > 0.001) {
      vec3 wall = uCore * (0.62 - vLayer * 0.4) * (0.55 + facing * 0.95);
      gl_FragColor = vec4(wall, edgeMask * uOpacity);
      return;
    }

    // **One body colour, reached quickly.** Spread over 0.55 — more than half
    // the half-width of a stroke — the gradient never settled on a colour, so
    // every stroke was a tube shading from its edge to its middle rather than
    // an object with a colour. 0.3 leaves the middle of the stroke a plain,
    // solid blue and keeps the shading for the edge, where a real surface
    // turns away.
    vec3 colour = mix(uEdge, uCore, smoothstep(0.0, 0.3, thickness));

    // A rim that catches the light all round the silhouette — quietly. It was
    // 0.85 over the outer third of the stroke, which is a white casing, not a
    // highlight: a letter wearing two bright outlines reads as a glowing
    // outline of a letter and not as a letter made of something.
    float rim = pow(1.0 - smoothstep(0.0, 0.2, thickness), 2.0);
    colour += uEdge * rim * 0.3;

    // A polished bevel: a bright band a little way inside the outline, the way
    // a cut edge catches light. This is what separates a stone from a sticker —
    // the outline stops being where the colour ends and becomes a surface that
    // turns. Narrowed and dimmed with the rim, for the same reason.
    float bevel = smoothstep(0.0, 0.07, thickness) * (1.0 - smoothstep(0.07, 0.22, thickness));
    colour += mix(uEdge, vec3(1.0), 0.25) * bevel * 0.3;

    // One travelling glint, so the stone is never flat while the child moves.
    // A sheen that crosses it now, rather than a bright bar laid over it.
    float sweep = sin((vUv.x + vUv.y) * 6.0 - uTime * 1.1);
    float glint = pow(max(sweep, 0.0), 14.0) * (0.2 + thickness * 0.5);
    colour += vec3(1.0) * glint * 0.22;

    // The specular: tighter and weaker, so it is a point of light on a surface
    // rather than a lit band running the length of every stroke.
    colour += vec3(1.0) * pow(facing, 36.0) * 0.4;

    // A stone is lit from inside as well as outside: light enters it, bounces
    // around and comes back out of the thick parts. Kept, because without it
    // the core goes to near-black against a dark room — but at a quarter of
    // what it was, because at 0.45 the stone was its own light source and
    // nothing could be read on it as shading.
    colour += uCore * (0.1 + thickness * 0.3);

    // **Where the solidity actually comes from.** Light and shade across the
    // form, with a real dark side: 0.82 to 1.37 is a flat object lit evenly,
    // 0.62 to 1.42 is one that has a top and an underside.
    colour *= 0.62 + facing * 0.8;

    // Glass thins in the middle, not at the rim: the edges of a real stone are
    // where it is least see-through, because you are looking through more of it.
    // Less see-through all round than it was — a thing the child can believe is
    // sitting on the table has to stop the table showing through it.
    float body = mix(1.0, 0.6 + rim * 0.3 + bevel * 0.2, uGlass);
    gl_FragColor = vec4(colour, edgeMask * min(body, 1.0) * uOpacity);
  }
`;
