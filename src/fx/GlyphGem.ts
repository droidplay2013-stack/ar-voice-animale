import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  type Object3D,
} from 'three';
import { filterForARMovement } from './textureQuality';
import type { Disposable } from '@/core/Disposable';
import { buildGlyphSolid, SOLID_LIGHT } from './glyphSolid';
import { LETTER_HEIGHT, LETTER_MAX_WIDTH } from './letterSize';
import { rasteriseGlyph, type GlyphRaster } from './ShapeSampler';
import { paintFor } from './WordFigure';

/**
 * The letter the dust leaves behind: a solid, coloured body.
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
 * One closed mesh from the same rasterised glyph the dust is sampled from, so
 * the two line up exactly: see `glyphSolid.ts`. It writes depth, so it hides
 * its own far side, and it is lit from a fixed point in the room, so its shading
 * moves over it as it turns.
 *
 * It was fourteen flat copies of the picture stacked up, shaded to pass for a
 * solid face on. From the side they were fourteen copies: «كانه طبقات مكررة».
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
 * angle where the letter starts showing its side and reads as the click's turn
 * instead.
 */
const LEAN_ANGLE = 0.45;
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
/** What a picture throws into the air around it. */
const PLAIN_LIGHT = new Color(0xfff1d6);

/** How the letter is moving at this moment, for something to move along with it. */
export interface ShapeMotion {
  /** Times its own size, 1 at rest. */
  readonly swell: number;
  /** Metres off its resting place, and to the side of it. */
  readonly lift: number;
  readonly aside: number;
  /** Radians round, and radians over. */
  readonly turn: number;
  readonly tilt: number;
  /** 0 to `SQUASH`: how flat a landing has made it. */
  readonly squash: number;
  /** 0 to 1, and the colour the dance has reached. */
  readonly dance: number;
  readonly colour: Color;
}

export class GlyphGem implements Disposable {
  readonly object3D = new Group();

  private readonly mesh: Mesh;
  private geometry = new BufferGeometry();
  private readonly material: ShaderMaterial;
  private readonly glow: Mesh;
  private readonly glowGeometry: PlaneGeometry;
  private readonly glowMaterial: ShaderMaterial;
  private texture: CanvasTexture | undefined;
  /** The thing's own colours and features; a letter has none and is a jewel. */
  private picture: CanvasTexture | undefined;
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
  /** Reused: read once a frame. */
  private readonly moving = {
    swell: 1, lift: 0, aside: 0, turn: 0, tilt: 0, squash: 0, dance: 0, colour: new Color(),
  };

  constructor(options: GlyphGemOptions = {}) {
    this.height = options.height ?? LETTER_HEIGHT;
    this.maxWidth = options.maxWidth ?? LETTER_MAX_WIDTH;
    this.core.setHex(options.core ?? JEWELS[0]!.core);
    this.edge.setHex(options.edge ?? JEWELS[0]!.edge);
    this.resolution = options.resolution ?? 256;

    this.material = new ShaderMaterial({
      uniforms: {
        uCore: { value: new Color(options.core ?? JEWELS[0]!.core) },
        uEdge: { value: new Color(options.edge ?? JEWELS[0]!.edge) },
        uOpacity: { value: 0 },
        uGlass: { value: 0 },
        uLight: { value: 1 },
        uTime: { value: 0 },
        uPicture: { value: null },
        uPictured: { value: 0 },
        uDance: { value: 0 },
      },
      vertexShader: GEM_VERTEX_SHADER,
      fragmentShader: GEM_FRAGMENT_SHADER,
      // For the fade alone. It writes depth all the same, which is what makes it
      // one body: whatever is behind its surface, its own far side included,
      // is hidden.
      transparent: true,
      depthWrite: true,
    });

    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.name = 'glyph-gem';
    // The geometry is swapped for every letter, and there is only ever one.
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
    // afford. One quad, drawn before the stone so it sits behind it.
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

    // Order matters: the glow writes no depth, so it has to be drawn first for
    // the stone to cover it. It goes under the stone, never over it.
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
  cut(glyph: string, picture?: { readonly faceAt?: number }): boolean {
    const raster = rasteriseGlyph(glyph, this.resolution);
    if (!raster) return false;

    this.currentRaster = raster;
    const solid = buildGlyphSolid(raster);
    this.geometry.dispose();
    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(solid.positions, 3));
    this.geometry.setAttribute('normal', new BufferAttribute(solid.normals, 3));
    this.geometry.setIndex(new BufferAttribute(solid.indices, 1));
    this.mesh.geometry = this.geometry;
    // Before the next line, which packs the outline over the raster's colours.
    this.picture?.dispose();
    this.picture = picture ? new CanvasTexture(paintFor(raster, picture.faceAt)) : undefined;
    if (this.picture) filterForARMovement(this.picture);
    this.material.uniforms['uPicture']!.value = this.picture ?? null;
    this.material.uniforms['uPictured']!.value = this.picture ? 1 : 0;
    this.paint();
    this.texture?.dispose();
    this.texture = new CanvasTexture(buildGemTexture(raster));
    // Mipmapped and anisotropic, like every canvas texture here — see
    // `textureQuality` for why that is not the default three shows you. It
    // matters most on this one: a distance field is the one kind of texture
    // that mipmaps *perfectly*, because the average of two distances is a
    // distance, so the bevel the shader recovers from it survives the whole
    // chain rather than softening down it.
    filterForARMovement(this.texture);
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
   * The solid is in the canvas's own frame, and so is the glow's quad, but the
   * glyph fills only part of the canvas. Sizing the quad to the requested height therefore makes the *letter* far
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
    const tint = (this.glowMaterial.uniforms['uTint']!.value as Color).copy(edge);
    // A red heart is not a violet lamp: its light is plain, until it dances.
    if (this.picture) tint.lerp(PLAIN_LIGHT, 1 - this.dancing);
    this.material.uniforms['uDance']!.value = this.dancing;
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
   * The letter is **not** a billboard: it is a solid, and it keeps whatever
   * heading the scene was placed at. Turning it edge-on and round therefore
   * shows the thickness it actually has. This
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
    // Its light and never its opacity: a dim room made the body see-through.
    this.material.uniforms['uLight']!.value = next;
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

  /** Everything the child's noises are doing to it. The object is reused. */
  get motion(): ShapeMotion {
    const m = this.moving;
    m.swell = this.swell;
    m.lift = this.lift + this.danceRise;
    m.aside = this.sway;
    m.turn = this.mesh.rotation.y;
    m.tilt = this.mesh.rotation.z;
    m.squash = this.squash;
    m.dance = this.dancing;
    m.colour.copy(this.material.uniforms['uEdge']!.value as Color);
    return m;
  }

  private get squash(): number {
    return Math.sin((this.squashLeft / SQUASH_SECONDS) * Math.PI) * SQUASH;
  }

  private get danceRise(): number {
    return this.dancing * Math.sin(this.danceClock * DANCE_PACE * Math.PI * 4) * DANCE_RISE;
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
      this.material.uniforms['uOpacity']!.value = this.visibility;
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
    const { squash } = this;
    this.mesh.scale.set(grown * (1 + squash * 0.6), grown * (1 - squash), grown);
    // The rest offset centres the glyph on the mesh, and it scales with it or
    // the letter drifts sideways as it grows.
    const ratio = this.quad > 0 ? grown / this.quad : 1;
    // The hop and the dance **add**. A clap during a whistle should still
    // read as a clap, not be swallowed by whichever effect wrote the position
    // last.
    // The squash is against the table, so the letter's foot stays where it was.
    const raised =
      this.lift + this.danceRise - squash * this.height * 0.5;
    const aside = this.restX * ratio + this.sway;
    this.mesh.position.set(aside, this.restY * ratio + raised, 0);
    // The spill follows the stone exactly, only wider, and sits a few
    // millimetres behind it so the two never fight for the same pixel while
    // the child walks round the desk.
    const spread = grown * GLOW_SPREAD;
    this.glow.scale.set(spread, spread, 1);
    this.glow.position.set(aside, this.restY * ratio + raised, -0.004);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.glowGeometry.dispose();
    this.glowMaterial.dispose();
    this.texture?.dispose();
    this.picture?.dispose();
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
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPlace;

  void main() {
    // The solid's own frame is the canvas: where a point is says what is on it.
    vUv = position.xy + 0.5;
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = place.xyz;
    vNormal = mat3(modelMatrix) * normal;
    gl_Position = projectionMatrix * viewMatrix * place;
  }
`;

const GEM_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform float uOpacity;
  uniform float uGlass;
  uniform float uLight;
  uniform float uTime;
  uniform sampler2D uPicture;
  uniform float uPictured;
  uniform float uDance;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPlace;
${SOLID_LIGHT}
  void main() {
    vec3 normal = normalize(vNormal);
    vec3 eye = normalize(cameraPosition - vPlace);

    vec3 colour = mix(uCore, uEdge, 0.2) * roomShade(normal);
    colour += vec3(1.0) * roomShine(normal, eye);

    // Where it turns away from the eye it picks up the room.
    float rim = pow(1.0 - max(dot(normal, eye), 0.0), 3.0);
    colour += uEdge * rim * 0.22 * (0.7 + normal.y * 0.3);

    // A slow sheen, so it is never quite still.
    float sweep = sin((vPlace.x + vPlace.y) * 14.0 - uTime * 1.1);
    colour += uEdge * pow(max(sweep, 0.0), 18.0) * 0.07;

    // A picture keeps its own colours, and only a whistle washes over them.
    if (uPictured > 0.5) {
      vec3 own = texture2D(uPicture, vUv).rgb;
      own = mix(own, uEdge, uDance * 0.35);
      colour = own * roomShade(normal) + vec3(1.0) * roomShine(normal, eye) * 0.5;
    }

    // Solid unless the dial asks for glass, and then thinnest in the middle.
    float seen = 1.0 - uGlass * 0.7 * (1.0 - rim);
    gl_FragColor = vec4(colour * uLight, seen * uOpacity);
  }
`;
