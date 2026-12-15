import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Camera,
  type Texture,
} from 'three';
import type { Disposable } from '@/core/Disposable';
import { rasteriseGlyph } from './ShapeSampler';

/**
 * Ten musical notes, drifting round the stage and twinkling with the music.
 *
 * These replace what the dust used to do here. Dust can *become* one shape at a
 * time and does it beautifully — it is how the studio draws a letter — but a
 * party wants many notes at once, each legible as a note. A cloud of points
 * scattered into ten shapes at once is a haze; ten whole symbols is a swarm.
 *
 * Each note is one textured quad turned to face the camera. They are not
 * spawned and destroyed: the same ten exist for the life of the party and are
 * simply faded in when the music starts, which is what keeps a fast track from
 * ever costing an allocation.
 *
 * **Twinkling is what sells them.** A note at constant brightness reads as a
 * sticker; one that pulses reads as light. Each has its own phase so they never
 * blink together, and the beat lifts all of them at once over the top of that.
 */

/** Enough to feel like music, few enough that each stays legible. */
const COUNT = 10;

/** The glyphs, drawn from the system font like every other shape in this game. */
const GLYPHS: readonly string[] = ['♪', '♫', '♩', '♬', '🎵', '🎶'];

/** Bright and light: these are added to what is behind them. */
const TINTS: readonly number[] = [
  0xff6ec7, 0x7ce7ff, 0xffe066, 0x9dff8a, 0xc08cff, 0xff9a6c, 0x6cf0d0,
];

/** Seconds to fade the swarm in or out. */
const FADE = 0.8;

interface Note {
  readonly mesh: Mesh;
  readonly material: MeshBasicMaterial;
  /** Where it sits around the stage. */
  angle: number;
  radius: number;
  height: number;
  /** How fast it goes round, and how it bobs and twinkles. */
  spin: number;
  bobSpeed: number;
  bobHeight: number;
  twinklePhase: number;
  twinkleSpeed: number;
  size: number;
}

export class NoteSwarm implements Disposable {
  readonly object3D: Group = new Group();

  private readonly notes: Note[] = [];
  private readonly textures = new Map<string, Texture>();
  private readonly geometry = new PlaneGeometry(1, 1);
  private clock = 0;
  private visibility = 0;
  private target = 0;
  private scale = 1;
  private beat = 0;

  constructor() {
    for (let i = 0; i < COUNT; i++) {
      const material = new MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        color: new Color(TINTS[i % TINTS.length] as number),
        depthWrite: false,
        blending: AdditiveBlending,
      });
      const mesh = new Mesh(this.geometry, material);
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.object3D.add(mesh);

      // Spread deliberately rather than randomly: ten random angles clump, and
      // a clump of notes on one side of a stage looks like a mistake.
      const angle = (i / COUNT) * Math.PI * 2 + Math.random() * 0.3;
      this.notes.push({
        mesh,
        material,
        angle,
        // Rings at different distances so they read as a volume, not a fence.
        radius: 0.34 + (i % 3) * 0.15 + Math.random() * 0.08,
        height: 0.16 + Math.random() * 0.4,
        // Some go the other way. All turning together reads as a carousel.
        spin: (Math.random() < 0.35 ? -1 : 1) * (0.12 + Math.random() * 0.16),
        bobSpeed: 0.7 + Math.random() * 0.9,
        bobHeight: 0.03 + Math.random() * 0.05,
        twinklePhase: Math.random() * Math.PI * 2,
        twinkleSpeed: 2.2 + Math.random() * 2.6,
        size: 0.075 + Math.random() * 0.045,
      });
    }
    this.cut();
  }

  /** Whether any of the swarm is on screen. */
  get isShowing(): boolean {
    return this.visibility > 0.002;
  }

  setScale(scale: number): void {
    this.scale = scale;
  }

  show(): void {
    this.target = 1;
  }

  hide(): void {
    this.target = 0;
  }

  /**
   * One frame.
   *
   * `beat` lifts the whole swarm at once, over the top of each note's own
   * twinkle — so a drum makes them all flash together while they keep
   * shimmering independently between hits.
   */
  update(delta: number, beat: number, camera?: Camera): void {
    this.clock += delta;
    // Chased down rather than assigned, so a beat's flash decays instead of
    // switching off between frames.
    this.beat = Math.max(beat, this.beat - delta * 3.4);

    if (this.visibility !== this.target) {
      const step = delta / FADE;
      const difference = this.target - this.visibility;
      this.visibility =
        Math.abs(difference) <= step ? this.target : this.visibility + Math.sign(difference) * step;
    }
    if (this.visibility <= 0.002) {
      for (const note of this.notes) note.mesh.visible = false;
      return;
    }

    for (const note of this.notes) {
      note.angle += note.spin * delta * (0.6 + this.beat * 1.2);
      const bob = Math.sin(this.clock * note.bobSpeed + note.twinklePhase) * note.bobHeight;

      note.mesh.position.set(
        Math.cos(note.angle) * note.radius * this.scale,
        (note.height + bob) * this.scale,
        Math.sin(note.angle) * note.radius * this.scale,
      );
      // Turned to the camera each frame: a note seen edge-on is a line, and a
      // swarm of lines is nothing at all.
      if (camera) note.mesh.quaternion.copy(camera.quaternion);

      const twinkle = 0.55 + 0.45 * Math.sin(this.clock * note.twinkleSpeed + note.twinklePhase);
      const flash = 1 + this.beat * 0.45;
      note.material.opacity = this.visibility * twinkle * Math.min(flash, 1.4);
      const size = note.size * this.scale * (0.85 + twinkle * 0.2) * flash;
      note.mesh.scale.set(size, size, 1);
      note.mesh.visible = true;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    for (const note of this.notes) note.material.dispose();
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.object3D.removeFromParent();
  }

  /** Gives each note a glyph. Rasterised once per glyph and shared. */
  private cut(): void {
    this.notes.forEach((note, index) => {
      const glyph = GLYPHS[index % GLYPHS.length] as string;
      const texture = this.texture(glyph);
      if (texture) note.material.map = texture;
      note.material.needsUpdate = true;
    });
  }

  private texture(glyph: string): Texture | undefined {
    const cached = this.textures.get(glyph);
    if (cached) return cached;

    const raster = rasteriseGlyph(glyph, 128);
    if (!raster) return undefined;

    const texture = new CanvasTexture(raster.canvas);
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    this.textures.set(glyph, texture);
    return texture;
  }
}
