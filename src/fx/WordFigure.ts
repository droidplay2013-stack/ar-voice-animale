import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Mesh,
  Color,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
  type Camera,
} from 'three';
import { filterForARMovement } from './textureQuality';
import type { ShapeMotion } from './GlyphGem';
import type { Disposable } from '@/core/Disposable';
import { buildGlyphSolid, SOLID_LIGHT } from './glyphSolid';
import { distanceField, rasteriseGlyph, type GlyphRaster } from './ShapeSampler';

/**
 * The word's picture, as one solid figure in the picture's own colours.
 *
 * It was a flat projection: scan lines, a red and blue split and a bright rim
 * over a see-through picture. Those are copies of the outline laid over each
 * other, and that is how it was read: «كانه طبقات مكررة . اريده كانه جسم واحد 3d».
 *
 * The body is the same closed solid the letters are made of, with the picture
 * painted on both faces. An earlier solid failed because it always turned to face
 * the child, which hides the depth. This one faces them and then **swings slowly
 * to either side**, so its thickness comes into view without them walking round.
 *
 * The colours are the lesson (an apple is red, a leaf is green), so the light
 * changes how bright they are and never what colour they are.
 */

/** Seconds to fade in or out. */
const FADE = 0.45;
/** How far it swings to each side of the child, in radians, and how quickly. */
const SWING = 0.6;
const SWING_SPEED = 0.9;
/** The table, in the frame the figure is placed in; a hair above, as the letter's shadow is. */
const TABLE = 0.003;

/**
 * How much of the letter's swelling the picture takes, and how far it steps
 * aside for it. It is half as tall again as the letter to begin with, so growing
 * by the same share the two would run into each other.
 */
const SWELL_SHARE = 0.55;
const STEP_ASIDE = 0.08;

/** How the creature moves. */
export type FigureMotion = 'still' | 'hop' | 'waddle' | 'swim' | 'float';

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
const MOTIONS: Record<FigureMotion, (t: number) => Pose> = {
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

export class WordFigure implements Disposable {
  readonly object3D: Group = new Group();

  private readonly holder = new Group();
  private readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly shadow: Mesh;
  private readonly shadowMaterial: ShaderMaterial;
  private colour: CanvasTexture | undefined;
  private raster: GlyphRaster | undefined;
  private readonly height: number;
  private quad = 1;
  private clock = 0;
  private visibility = 0;
  private target = 0;
  private motion: FigureMotion = 'still';
  private along: ShapeMotion | undefined;
  /** Reused each frame rather than allocated; this runs sixty times a second. */
  private readonly facing = new Vector3();
  private readonly here = new Vector3();

  constructor(options: { height?: number } = {}) {
    this.height = options.height ?? 0.2;

    this.material = new ShaderMaterial({
      // For the fade alone: it writes depth, so it hides its own far side.
      transparent: true,
      depthWrite: true,
      uniforms: {
        uColour: { value: null },
        uOpacity: { value: 0 },
        uLight: { value: 1 },
        uWash: { value: new Color() },
        uDance: { value: 0 },
      },
      vertexShader: FIGURE_VERTEX_SHADER,
      fragmentShader: FIGURE_FRAGMENT_SHADER,
    });
    this.mesh = new Mesh(new BufferGeometry(), this.material);
    this.mesh.name = 'word-figure';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.holder.add(this.mesh);
    this.object3D.add(this.holder);

    this.shadowMaterial = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uOpacity: { value: 0 } },
      vertexShader: SHADOW_VERTEX_SHADER,
      fragmentShader: SHADOW_FRAGMENT_SHADER,
    });
    this.shadow = new Mesh(new PlaneGeometry(1, 1), this.shadowMaterial);
    this.shadow.name = 'word-figure-shadow';
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = -1;
    this.object3D.add(this.shadow);

    this.mesh.visible = false;
    this.shadow.visible = false;
  }

  get isShowing(): boolean {
    return this.target > 0;
  }

  /** The raster, for anything that wants the same silhouette. */
  get currentRaster(): GlyphRaster | undefined {
    return this.raster;
  }

  /** Makes a glyph's figure and gives it a way of moving. */
  cut(glyph: string, motion: FigureMotion = 'still'): boolean {
    const raster = rasteriseGlyph(glyph, 256);
    if (!raster) return false;

    this.raster = raster;
    this.motion = motion;
    this.clock = 0;

    const solid = buildGlyphSolid(raster);
    this.mesh.geometry.dispose();
    this.mesh.geometry = new BufferGeometry();
    this.mesh.geometry.setAttribute('position', new BufferAttribute(solid.positions, 3));
    this.mesh.geometry.setAttribute('normal', new BufferAttribute(solid.normals, 3));
    this.mesh.geometry.setIndex(new BufferAttribute(solid.indices, 1));

    this.colour?.dispose();
    this.colour = new CanvasTexture(paintFor(raster));
    filterForARMovement(this.colour);
    this.material.uniforms['uColour']!.value = this.colour;

    // The solid is one unit per canvas but the glyph fills only part of it, so
    // it scales by the share it occupies and shifts to put the glyph's centre
    // on the mesh, the same correction every other glyph object makes.
    // By its longer side: a fish as tall as an apple would fill the table.
    const longest = Math.max(raster.maxX - raster.minX, raster.maxY - raster.minY, 1);
    this.quad = (this.height * raster.size) / longest;
    const midX = (raster.minX + raster.maxX) / 2;
    const midY = (raster.minY + raster.maxY) / 2;
    this.mesh.position.set(
      -((midX - raster.size / 2) / raster.size) * this.quad,
      ((midY - raster.size / 2) / raster.size) * this.quad,
      0,
    );
    return true;
  }

  show(): void {
    this.target = 1;
  }

  hide(): void {
    this.target = 0;
  }

  /**
   * Moves the picture the way the letter beside it is moving.
   *
   * «اريد للمؤثرات ان تؤثر على الباء والبيت»: a clap hopped the letter and left
   * the house standing. Read from the letter rather than worked out again here,
   * so the two can never answer one clap differently.
   */
  moveWith(motion: ShapeMotion): void {
    this.along = motion;
  }

  update(delta: number, camera?: Camera): void {
    this.clock += delta;

    // Turned about the vertical axis only, so it stays upright.
    let heading = 0;
    if (camera) {
      camera.getWorldPosition(this.facing);
      this.object3D.getWorldPosition(this.here);
      heading = Math.atan2(this.facing.x - this.here.x, this.facing.z - this.here.z);
    }
    const { along } = this;
    this.holder.rotation.y =
      heading + Math.sin(this.clock * SWING_SPEED) * SWING + (along?.turn ?? 0);

    const pose = MOTIONS[this.motion]((this.clock / CYCLE_SECONDS) % 1);
    const grown = 1 + ((along?.swell ?? 1) - 1) * SWELL_SHARE;
    const squash = along?.squash ?? 0;
    const lift = along?.lift ?? 0;
    const x = pose.x * this.height + (along?.aside ?? 0) + (grown - 1) * STEP_ASIDE;
    // It grows up from its foot, and lands on it.
    const foot = ((grown * (1 - squash) - 1) * this.height) / 2;
    this.holder.position.set(x, pose.y * this.height + lift + foot, 0);
    this.holder.rotation.z = pose.lean + (along?.tilt ?? 0);
    // On the holder, whose origin is the picture's own middle.
    this.holder.scale.set(grown * (1 + squash * 0.6), grown * (1 - squash), grown);
    this.mesh.scale.set(this.quad * pose.squash, this.quad * pose.stretch, this.quad);
    this.material.uniforms['uDance']!.value = along?.dance ?? 0;
    if (along) (this.material.uniforms['uWash']!.value as Color).copy(along.colour);

    // On the table under it, and smaller as it rises off it.
    this.shadow.position.set(x, TABLE - this.object3D.position.y, 0);
    const wide = this.height * 1.3 * grown * (1 - pose.y * 0.5) * Math.max(0.5, 1 - Math.max(0, lift) * 3);
    this.shadow.scale.set(wide, wide * 0.6, 1);

    if (this.visibility === this.target) return;
    const step = delta / FADE;
    const difference = this.target - this.visibility;
    this.visibility =
      Math.abs(difference) <= step ? this.target : this.visibility + Math.sign(difference) * step;
    this.material.uniforms['uOpacity']!.value = this.visibility;
    this.shadowMaterial.uniforms['uOpacity']!.value = this.visibility;
    this.mesh.visible = this.visibility > 0.002;
    this.shadow.visible = this.mesh.visible;
  }

  /** How bright the room is: it dims the figure, and never thins it. */
  setRoomLight(intensity: number): void {
    this.material.uniforms['uLight']!.value = Math.min(Math.max(intensity, 0.55), 1.15);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.shadow.geometry.dispose();
    this.material.dispose();
    this.shadowMaterial.dispose();
    this.colour?.dispose();
    this.object3D.removeFromParent();
  }
}

/** How deep the line drawn round a picture may go, over the canvas, and how dark it is. */
const LINE_DEPTH = 0.07;
const LINE_DARK = 90;

/**
 * The picture's colours, without the line round it and carried past its outline.
 *
 * Windows draws these pictures with a black line round them. On a flat picture
 * that is a line; on the side of a solid it is a black slab as thick as the body.
 * Every dark point joined to the outside, no deeper than such a line goes, takes
 * the nearest colour that is not part of it. A thing that is black itself is
 * black further in too, and stays so.
 */
export function carryColoursOut(
  pixels: Uint8ClampedArray,
  alpha: Float32Array,
  size: number,
): Uint8ClampedArray<ArrayBuffer> {
  const count = size * size;
  const out = new Uint8ClampedArray(count * 4);
  const depth = distanceField(alpha, size);
  const deepest = LINE_DEPTH * size;
  const dark = (i: number): boolean =>
    Math.max(pixels[i * 4]!, pixels[i * 4 + 1]!, pixels[i * 4 + 2]!) < LINE_DARK;
  const beside = (i: number): number[] => {
    const x = i % size;
    return [x > 0 ? i - 1 : -1, x < size - 1 ? i + 1 : -1, i - size, i + size].filter(
      (at) => at >= 0 && at < count,
    );
  };

  // Everything outside, and the line reached from there.
  const bare = new Uint8Array(count);
  let edge: number[] = [];
  for (let i = 0; i < count; i++) {
    if (alpha[i]! < 0.98) {
      bare[i] = 1;
      edge.push(i);
    }
  }
  for (let k = 0; k < edge.length; k++) {
    for (const at of beside(edge[k]!)) {
      if (bare[at] || !dark(at) || depth[at]! > deepest) continue;
      bare[at] = 1;
      edge.push(at);
    }
  }
  // And one more, for where the line is blended into the colour beside it.
  for (const i of edge.slice()) for (const at of beside(i)) if (depth[at]! <= deepest) bare[at] = 1;

  edge = [];
  for (let i = 0; i < count; i++) {
    out[i * 4 + 3] = 255;
    if (bare[i]) continue;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = pixels[i * 4 + c]!;
    edge.push(i);
  }
  // Nothing but line: better the picture as it was than a black shape.
  if (edge.length === 0) return new Uint8ClampedArray(pixels);
  for (let k = 0; k < edge.length; k++) {
    const from = edge[k]!;
    for (const at of beside(from)) {
      if (!bare[at]) continue;
      bare[at] = 0;
      for (let c = 0; c < 3; c++) out[at * 4 + c] = out[from * 4 + c]!;
      edge.push(at);
    }
  }
  return out;
}

/**
 * Those colours on a canvas of their own: the raster's is read by others.
 *
 * `faceAt` paints two eyes and a smile that far down it, for a picture that is
 * one flat colour and has nothing on it to look at.
 */
export function paintFor(raster: GlyphRaster, faceAt?: number): HTMLCanvasElement {
  const { size, alpha } = raster;
  const pixels = raster.canvas.getContext('2d')?.getImageData(0, 0, size, size).data;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d');
  if (!pixels || !context) return raster.canvas;
  context.putImageData(new ImageData(carryColoursOut(pixels, alpha, size), size, size), 0, 0);
  if (faceAt !== undefined) paintFace(context, raster, faceAt);
  return canvas;
}

function paintFace(context: CanvasRenderingContext2D, raster: GlyphRaster, faceAt: number): void {
  const x = (raster.minX + raster.maxX) / 2;
  const y = raster.minY + raster.height * faceAt;
  const unit = raster.width;
  const dot = (dx: number, dy: number, r: number, colour: string, tall = 1): void => {
    context.fillStyle = colour;
    context.beginPath();
    context.ellipse(x + dx * unit, y + dy * unit, r * unit, r * tall * unit, 0, 0, Math.PI * 2);
    context.fill();
  };
  for (const side of [-1, 1]) {
    dot(side * 0.1, -0.03, 0.035, '#2b1a12', 1.35);
    dot(side * 0.1 + 0.012, -0.05, 0.012, '#ffffff');
    dot(side * 0.17, 0.05, 0.035, 'rgba(255, 105, 120, 0.55)', 0.7);
  }
  context.strokeStyle = '#2b1a12';
  context.lineWidth = 0.022 * unit;
  context.lineCap = 'round';
  context.beginPath();
  context.arc(x, y + 0.03 * unit, 0.06 * unit, 0.15 * Math.PI, 0.85 * Math.PI);
  context.stroke();
}

const FIGURE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPlace;

  void main() {
    // The solid's own frame is the canvas, so where a point is says what is
    // painted there, on the front, the back and the wall between.
    vUv = position.xy + 0.5;
    vec4 place = modelMatrix * vec4(position, 1.0);
    vPlace = place.xyz;
    vNormal = mat3(modelMatrix) * normal;
    gl_Position = projectionMatrix * viewMatrix * place;
  }
`;

const FIGURE_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uColour;
  uniform float uOpacity;
  uniform float uLight;
  uniform vec3 uWash;
  uniform float uDance;

  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vPlace;
${SOLID_LIGHT}
  void main() {
    vec3 normal = normalize(vNormal);
    vec3 eye = normalize(cameraPosition - vPlace);

    vec3 colour = texture2D(uColour, vUv).rgb;
    colour = mix(colour, uWash, uDance * 0.35);
    colour *= roomShade(normal);
    colour += vec3(1.0) * roomShine(normal, eye) * 0.5;

    gl_FragColor = vec4(colour * uLight, uOpacity);
  }
`;

const SHADOW_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHADOW_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying vec2 vUv;

  void main() {
    float away = clamp(length(vUv - 0.5) * 2.0, 0.0, 1.0);
    float dark = pow(1.0 - away, 1.6);
    gl_FragColor = vec4(0.04, 0.05, 0.08, dark * 0.5 * uOpacity);
  }
`;
