import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Texture,
} from 'three';
import type { Disposable } from '@/core/Disposable';
import { rasteriseGlyph } from './ShapeSampler';

/**
 * The marks that pop around a character's head in animation.
 *
 * Not particles and not a formed shape: a handful of **whole symbols** that
 * appear beside the genie, drift outward and up, tumble, and fade. Anime uses
 * these because a face alone cannot carry a feeling at small size — the symbol
 * says what the expression is, from across the room, in one frame.
 *
 * Each mark is one textured quad facing the camera. There is a fixed pool of
 * them and spawning takes the oldest rather than allocating, so a track with a
 * fast beat cannot grow the scene: the same twelve quads are reused for the
 * whole party.
 */

/** How many marks can be in the air at once. Beyond this it is confetti. */
const POOL = 12;

/** Seconds a mark lives. Long enough to read, short enough not to crowd. */
const LIFETIME = 1.35;

/** How far a mark drifts from where it appeared, in metres at scale 1. */
const DRIFT = 0.16;

/** Where marks appear around the genie, as a fraction of the orbit radius. */
const ORBIT = 0.09;

/**
 * The colours a mark can come out in.
 *
 * Tinted rather than left as the font drew them: most of these symbols are
 * monochrome glyphs, and a stream of identical grey quavers reads as a texture
 * rather than as music. A different bright colour each time makes each one a
 * separate event the eye can count.
 *
 * Kept light and saturated because they are added to whatever is behind them —
 * a dark tint on an additive quad is simply a dimmer one.
 */
const TINTS: readonly number[] = [
  0xff6ec7, 0x7ce7ff, 0xffe066, 0x9dff8a, 0xc08cff, 0xff9a6c,
];

interface Mark {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  /** Seconds left; zero means free. */
  life: number;
  angle: number;
  rise: number;
  spin: number;
  size: number;
}

export class MoodBurst implements Disposable {
  readonly object3D: Group = new Group();

  private readonly marks: Mark[] = [];
  private readonly textures = new Map<string, Texture>();
  private readonly geometry = new PlaneGeometry(1, 1);
  private next = 0;
  private scale = 1;

  constructor(private readonly symbols: readonly string[]) {
    for (let i = 0; i < POOL; i++) {
      const material = new MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        color: new Color(0xffffff),
        depthWrite: false,
        // Added rather than blended: these are meant to read as light the genie
        // is giving off, which is also what stops them looking like stickers
        // pasted over the camera image.
        blending: AdditiveBlending,
      });
      const mesh = new Mesh(this.geometry, material);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.object3D.add(mesh);
      this.marks.push({ mesh, material, life: 0, angle: 0, rise: 0, spin: 0, size: 0.05 });
    }
  }

  /** Scales the whole burst with whatever it is orbiting. */
  setScale(scale: number): void {
    this.scale = scale;
  }

  /**
   * Throws one mark into the air.
   *
   * `strength` scales how big and how fast it goes, so a heavy beat throws a
   * bigger symbol further — the burst reads the music rather than just counting
   * it.
   */
  pop(strength = 1): void {
    const symbol = this.symbols[Math.floor(Math.random() * this.symbols.length)];
    const texture = symbol ? this.texture(symbol) : undefined;
    if (!texture) return;

    // Round-robin rather than searching for a free slot: with a pool this small
    // the oldest mark is the right one to steal, and stealing is what keeps a
    // fast beat from needing a bigger pool.
    const mark = this.marks[this.next % this.marks.length] as Mark;
    this.next++;

    mark.material.map = texture;
    // Cycled rather than random: random repeats itself often enough that two
    // marks in a row match, and the child reads that as one note stuttering.
    mark.material.color.setHex(TINTS[this.next % TINTS.length] as number);
    mark.material.needsUpdate = true;
    mark.life = LIFETIME;
    // Spread around the genie rather than always to one side, and biased
    // upward: marks belong over a head, not under a chin.
    mark.angle = Math.random() * Math.PI * 2;
    mark.rise = 0.5 + Math.random() * 0.9;
    mark.spin = (Math.random() - 0.5) * 3.2;
    mark.size = (0.035 + Math.random() * 0.02) * (0.7 + strength * 0.6);
    mark.mesh.visible = true;
    mark.mesh.rotation.z = (Math.random() - 0.5) * 0.6;
  }

  update(delta: number): void {
    for (const mark of this.marks) {
      if (mark.life <= 0) continue;

      mark.life -= delta;
      if (mark.life <= 0) {
        mark.mesh.visible = false;
        mark.material.opacity = 0;
        continue;
      }

      // `age` runs 0 to 1 over the life, which is what every curve below reads.
      const age = 1 - mark.life / LIFETIME;
      const spread = ORBIT + DRIFT * age;
      mark.mesh.position.set(
        Math.cos(mark.angle) * spread * this.scale,
        (0.02 + mark.rise * DRIFT * age) * this.scale,
        Math.sin(mark.angle) * spread * 0.4 * this.scale,
      );
      mark.mesh.rotation.z += mark.spin * delta;

      // Pops to full size quickly then eases, which is what makes it read as a
      // *pop*: a symbol that grows evenly over its life looks like it is being
      // pushed rather than appearing.
      const pop = age < 0.18 ? age / 0.18 : 1;
      const shrink = 1 - Math.max(0, age - 0.7) / 0.3 * 0.35;
      const size = mark.size * pop * shrink * this.scale;
      mark.mesh.scale.set(size, size, 1);

      // Fades only at the end: a mark that fades from the moment it appears is
      // never fully seen, and the whole point is that it is legible.
      mark.material.opacity = age < 0.6 ? pop : 1 - (age - 0.6) / 0.4;
    }
  }

  /** Clears everything in the air, for leaving the mode mid-burst. */
  clear(): void {
    for (const mark of this.marks) {
      mark.life = 0;
      mark.mesh.visible = false;
      mark.material.opacity = 0;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    for (const mark of this.marks) mark.material.dispose();
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.object3D.removeFromParent();
  }

  /** Rasterises a symbol once and keeps it; the set is tiny and fixed. */
  private texture(symbol: string): Texture | undefined {
    const cached = this.textures.get(symbol);
    if (cached) return cached;

    // The same rasteriser the dust samples its letters from, at a quarter of
    // the resolution: these are drawn a few centimetres across.
    const raster = rasteriseGlyph(symbol, 128);
    if (!raster) return undefined;

    const texture = new CanvasTexture(raster.canvas);
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    this.textures.set(symbol, texture);
    return texture;
  }
}
