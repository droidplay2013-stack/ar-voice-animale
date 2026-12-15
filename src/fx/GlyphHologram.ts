import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Group,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Camera,
} from 'three';
import type { Disposable } from '@/core/Disposable';
import { distanceField, rasteriseGlyph, type GlyphRaster } from './ShapeSampler';

/**
 * The word's picture, shown as a hologram the genie projects.
 *
 * ### Why a hologram and not a solid
 *
 * Every earlier attempt fought the same losing battle. A flat quad with an
 * emoji on it reads as a **sticker**, and each fix made it a slightly better
 * sticker: lighting it from a fake normal, extruding it into a stack of layers,
 * turning it to face the child. The extrusion experiment settled it — three
 * renders from three angles came out *identical*, because a shape that always
 * turns towards you never shows the depth you paid for.
 *
 * A hologram has no such battle to lose. It is **supposed** to be flat, glowing
 * and half-transparent, so there is no pretence for the eye to catch. Facing the
 * child at every angle is simply what a projection does. And additive light over
 * a camera image genuinely *is* light in the room, which is what "integrated
 * into AR" means in the first place.
 *
 * It also speaks the game's own language: Foufou is a creature of light with
 * magic dust, and a glowing projection belongs to it in a way a lump of stone
 * never did.
 *
 * ### The one rule
 *
 * **It must not go monochrome cyan.** The classic film hologram is one colour,
 * and one colour would destroy the thing this mode exists to teach — an apple
 * being red, a leaf being green. So the treatment is applied *over* the emoji's
 * own colours: scan lines, flicker, a chromatic split and a glowing rim, with
 * the hues left alone.
 */

/** Seconds to fade in or out. */
const FADE = 0.45;

/** How the creature in the projection moves. */
export type HologramMotion = 'still' | 'hop' | 'waddle' | 'swim' | 'float';

interface Pose {
  readonly x: number;
  readonly y: number;
  readonly squash: number;
  readonly stretch: number;
  readonly lean: number;
}

const STILL: Pose = { x: 0, y: 0, squash: 1, stretch: 1, lean: 0 };

/**
 * How each creature moves, as a function of where it is in its cycle.
 *
 * One picture being *moved*, not a picture being redrawn: the rabbit's legs
 * never change. That is the honest limit of animating an emoji, and it hides
 * better than it sounds — what says "alive" to an eye is weight and timing, not
 * detail. A hop with a squash on landing carries a creature; the same hop
 * without the squash is a balloon on a string.
 *
 * Real frame-by-frame animation would need an artist and an asset per word.
 */
const MOTIONS: Record<HologramMotion, (t: number) => Pose> = {
  still: () => STILL,

  hop: (t) => {
    const cycle = Math.sin(t * Math.PI * 2);
    const lift = Math.max(0, cycle);
    const landing = Math.max(0, -cycle);
    return {
      x: 0,
      y: lift * 0.3,
      squash: 1 - landing * 0.2,
      stretch: 1 + lift * 0.1,
      lean: cycle * 0.08,
    };
  },

  waddle: (t) => {
    const cycle = Math.sin(t * Math.PI * 2);
    return { x: cycle * 0.05, y: Math.abs(cycle) * 0.07, squash: 1, stretch: 1, lean: cycle * 0.2 };
  },

  swim: (t) => ({
    x: Math.sin(t * Math.PI * 2) * 0.08,
    y: Math.sin(t * Math.PI * 4) * 0.04,
    squash: 1,
    stretch: 1,
    lean: Math.sin(t * Math.PI * 2 + 1.2) * 0.14,
  }),

  float: (t) => ({
    x: 0,
    y: Math.sin(t * Math.PI * 2) * 0.12,
    squash: 1,
    stretch: 1,
    lean: Math.sin(t * Math.PI * 2) * 0.05,
  }),
};

/** Seconds one motion cycle takes. Slow enough for a child to follow. */
const CYCLE_SECONDS = 1.5;

/**
 * How strong the scan lines are.
 *
 * Deliberately faint. Heavy banding is what makes a hologram *look* like one in
 * a film, and it is also what would take a letter away from a five-year-old who
 * is meeting it for the first time. Atmosphere loses to legibility here.
 */
const SCAN = 0.1;

export class GlyphHologram implements Disposable {
  readonly object3D: Group = new Group();

  private readonly holder = new Group();
  private readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly pool: Mesh;
  private readonly poolMaterial: ShaderMaterial;
  private colour: CanvasTexture | undefined;
  private depth: CanvasTexture | undefined;
  private raster: GlyphRaster | undefined;
  private readonly height: number;
  private quad = 1;
  private clock = 0;
  private visibility = 0;
  /** How bright the child's actual room is, 1 being an ordinary lit one. */
  private roomLight = 1;
  private target = 0;
  private motion: HologramMotion = 'still';
  /** Reused each frame rather than allocated; this runs sixty times a second. */
  private readonly facing = new Vector3();
  private readonly here = new Vector3();

  constructor(options: { height?: number } = {}) {
    this.height = options.height ?? 0.2;

    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      // Added, not blended. This is the whole reason the illusion holds: the
      // shape emits light into the camera image instead of covering it over.
      blending: AdditiveBlending,
      uniforms: {
        uColour: { value: null },
        uDepth: { value: null },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uScan: { value: SCAN },
      },
      vertexShader: HOLOGRAM_VERTEX_SHADER,
      fragmentShader: HOLOGRAM_FRAGMENT_SHADER,
    });

    this.mesh = new Mesh(new PlaneGeometry(1, 1), this.material);
    this.mesh.name = 'glyph-hologram';
    this.mesh.renderOrder = 2;
    this.holder.add(this.mesh);
    this.object3D.add(this.holder);

    // **Not a shadow.** A hologram casts none — but its light spills onto
    // whatever it is floating over, and *something* underneath is what stops a
    // hovering thing looking pasted on. The pool tightens as the creature rises,
    // which is the cue that ties it to the table it is hopping on.
    this.poolMaterial = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTint: { value: new Color(0x4fd8ff) },
        uOpacity: { value: 0 },
      },
      vertexShader: POOL_VERTEX_SHADER,
      fragmentShader: POOL_FRAGMENT_SHADER,
    });
    this.pool = new Mesh(new PlaneGeometry(1, 1), this.poolMaterial);
    this.pool.name = 'hologram-pool';
    this.pool.rotation.x = -Math.PI / 2;
    this.pool.renderOrder = 1;
    this.object3D.add(this.pool);

    this.mesh.visible = false;
    this.pool.visible = false;
  }

  get isShowing(): boolean {
    return this.target > 0;
  }

  /** The raster, for anything that wants the same silhouette. */
  get currentRaster(): GlyphRaster | undefined {
    return this.raster;
  }

  /** Draws a glyph and gives it a way of moving. */
  cut(glyph: string, motion: HologramMotion = 'still'): boolean {
    const raster = rasteriseGlyph(glyph, 256);
    if (!raster) return false;

    const depthCanvas = this.buildDepth(raster);
    if (!depthCanvas) return false;

    this.raster = raster;
    this.motion = motion;
    this.clock = 0;

    this.colour?.dispose();
    this.depth?.dispose();
    this.colour = new CanvasTexture(raster.canvas);
    this.depth = new CanvasTexture(depthCanvas);
    for (const texture of [this.colour, this.depth]) {
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
    }
    this.material.uniforms['uColour']!.value = this.colour;
    this.material.uniforms['uDepth']!.value = this.depth;
    this.material.needsUpdate = true;

    // The quad carries the whole canvas but the glyph fills only part of it, so
    // it scales by the share it occupies and shifts to put the glyph's centre
    // on the mesh — the same correction every other glyph object makes.
    this.quad = (this.height * raster.size) / raster.height;
    const midX = (raster.minX + raster.maxX) / 2;
    const midY = (raster.minY + raster.maxY) / 2;
    this.mesh.position.set(
      -((midX - raster.size / 2) / raster.size) * this.quad,
      ((midY - raster.size / 2) / raster.size) * this.quad,
      0,
    );
    this.pool.scale.setScalar(this.quad * 1.6);
    return true;
  }

  show(): void {
    this.target = 1;
  }

  hide(): void {
    this.target = 0;
  }

  update(delta: number, camera?: Camera): void {
    this.clock += delta;
    this.material.uniforms['uTime']!.value = this.clock;

    // Turned about the vertical axis only, so it stays upright. A projection
    // facing the child is correct; a projection lying on its back is not.
    if (camera) {
      camera.getWorldPosition(this.facing);
      this.object3D.getWorldPosition(this.here);
      this.holder.rotation.y = Math.atan2(
        this.facing.x - this.here.x,
        this.facing.z - this.here.z,
      );
    }

    const pose = MOTIONS[this.motion]((this.clock / CYCLE_SECONDS) % 1);
    this.holder.position.set(pose.x * this.height, pose.y * this.height, 0);
    this.holder.rotation.z = pose.lean;
    this.mesh.scale.set(this.quad * pose.squash, this.quad * pose.stretch, 1);
    this.pool.position.x = pose.x * this.height;
    this.pool.scale.setScalar(this.quad * 1.6 * (1 - pose.y * 0.5));

    if (this.visibility === this.target) return;
    const step = delta / FADE;
    const difference = this.target - this.visibility;
    this.visibility =
      Math.abs(difference) <= step ? this.target : this.visibility + Math.sign(difference) * step;
    this.applyBrightness();
    this.mesh.visible = this.visibility > 0.002;
    this.pool.visible = this.mesh.visible;
  }

  /**
   * How bright the room is.
   *
   * A projection is the one thing in the scene that *should* wash out in a
   * bright room and glow in a dim one — that is what being a projection
   * means — so it takes the room's light with a wider range than the stone,
   * which has to stay readable.
   */
  setRoomLight(intensity: number): void {
    const next = Math.min(Math.max(intensity, 0.45), 1.3);
    if (next === this.roomLight) return;
    this.roomLight = next;
    this.applyBrightness();
  }

  private applyBrightness(): void {
    const shown = this.visibility * this.roomLight;
    this.material.uniforms['uOpacity']!.value = shown;
    this.poolMaterial.uniforms['uOpacity']!.value = shown;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.pool.geometry.dispose();
    this.material.dispose();
    this.poolMaterial.dispose();
    this.colour?.dispose();
    this.depth?.dispose();
    this.object3D.removeFromParent();
  }

  /** The thickness field, on its own canvas so the emoji's colours survive. */
  private buildDepth(raster: GlyphRaster): HTMLCanvasElement | undefined {
    const { alpha, size } = raster;
    const field = distanceField(alpha, size);

    let deepest = 1;
    for (const value of field) deepest = Math.max(deepest, value);

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) return undefined;

    const image = context.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const value = Math.round(((field[i] as number) / deepest) * 255);
      image.data[i * 4] = value;
      image.data[i * 4 + 1] = value;
      image.data[i * 4 + 2] = value;
      image.data[i * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }
}

const HOLOGRAM_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HOLOGRAM_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uColour;
  uniform sampler2D uDepth;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uScan;

  varying vec2 vUv;

  float hash(float n) { return fract(sin(n) * 43758.5453); }

  void main() {
    // A tiny sideways split of the red and blue channels. Real projections tear
    // their colours apart a little, and this is the cheapest cue there is for
    // "projected" rather than "printed".
    float fringe = 0.004;
    float r = texture2D(uColour, vUv + vec2(fringe, 0.0)).r;
    vec4 art = texture2D(uColour, vUv);
    float b = texture2D(uColour, vUv - vec2(fringe, 0.0)).b;
    if (art.a < 0.02) discard;

    vec3 colour = vec3(r, art.g, b);
    float thickness = texture2D(uDepth, vUv).r;

    // Scan lines drifting slowly upward, kept faint on purpose: heavy banding
    // is what makes a hologram look like one in a film, and also what would
    // take a letter away from a child meeting it for the first time.
    float lines = 0.5 + 0.5 * sin((vUv.y * 260.0) - uTime * 2.4);
    float scan = 1.0 - uScan * lines;

    // Brightest where it is thinnest, which is how a projection sits in the
    // air — the opposite of the stone, and why the two read so differently.
    float rim = pow(1.0 - smoothstep(0.0, 0.3, thickness), 2.0);
    colour += colour * rim * 0.9;
    colour += vec3(0.55, 0.85, 1.0) * rim * 0.35;

    // A steady flicker, and a rare bad frame. Regular flicker alone reads as a
    // broken screen; the occasional stutter reads as a projector working hard.
    float wobble = 1.0 - 0.06 * hash(floor(uTime * 22.0));
    float dropout = hash(floor(uTime * 3.0) + 11.0) > 0.985 ? 0.55 : 1.0;

    float body = 0.55 + 0.45 * smoothstep(0.0, 0.25, thickness);
    float alpha = art.a * 0.82 * scan * wobble * dropout * body * uOpacity;

    gl_FragColor = vec4(colour * scan * wobble * dropout * uOpacity, alpha);
  }
`;

const POOL_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const POOL_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uTint;
  uniform float uOpacity;

  varying vec2 vUv;

  void main() {
    float away = length(vUv - 0.5) * 2.0;
    float glow = pow(1.0 - clamp(away, 0.0, 1.0), 2.4);
    gl_FragColor = vec4(uTint * glow * 0.55 * uOpacity, glow * 0.5 * uOpacity);
  }
`;
