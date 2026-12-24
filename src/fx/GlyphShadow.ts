import {
  CanvasTexture,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  type Group,
  type Vector3,
} from 'three';
import { filterForARMovement } from './textureQuality';
import { Group as ThreeGroup } from 'three';
import type { Disposable } from '@/core/Disposable';
import { LETTER_HEIGHT } from './letterSize';
import type { GlyphRaster } from './ShapeSampler';

/**
 * The shadow a standing letter casts on the surface below it.
 *
 * **Shaped like the letter, not like a disc.** A round smudge under a shape
 * says only "something is here"; the shape's own silhouette says "*this* is
 * here", and that agreement between an object and its shadow is one of the
 * things an eye checks without being asked. It is also nearly free: the same
 * raster the stone is cut from, drawn dark.
 *
 * Laid flat on the surface and squashed away from the viewer, which is what a
 * low sun does to an upright object. Not a correct projection — a correct one
 * needs a light position we do not have — but the cue that matters is *a dark
 * shape of the right outline on the ground*, and this is that.
 */

/** How far the shadow is flattened away from the letter, 1 being no squash. */
const FORESHORTEN = 0.42;
/** Slid back from the letter's foot, the way a shadow falls away from a light. */
const OFFSET = 0.035;

export class GlyphShadow implements Disposable {
  readonly object3D: Group = new ThreeGroup();

  private readonly mesh: Mesh;
  private readonly material: MeshBasicMaterial;
  private texture: CanvasTexture | undefined;
  private readonly height: number;
  /** Follows the stone's «حجم الحروف», or the shadow outgrows what casts it. */
  private heightScale = 1;
  /** The raster last cut, so a size change can re-fit without one. */
  private lastRaster: GlyphRaster | undefined;
  private visibility = 0;
  /** The mesh's resting size, before the letter swells or hops. */
  private restScaleX = 1;
  private restScaleY = 1;
  private restOffsetX = 0;
  private restOffsetZ = 0;
  /** How far the letter is off the surface, and how swollen it is. */
  private lift = 0;
  private swell = 1;
  private target = 0;
  private fadeSeconds = 0.6;
  /** How solid the thing above is: a shadow needs something to cast it. */
  private solidity = 1;
  private readonly peak: number;
  /** 0 on the surface, 1 at the top of a hop: how much the shadow has faded. */
  private airborne = 0;

  constructor(options: { height?: number; opacity?: number } = {}) {
    this.height = options.height ?? LETTER_HEIGHT;
    this.peak = options.opacity ?? 0.38;

    this.material = new MeshBasicMaterial({
      color: 0x0a0d14,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.mesh = new Mesh(new PlaneGeometry(1, 1), this.material);
    this.mesh.name = 'glyph-shadow';
    // Lying on the surface rather than standing up in it.
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
    this.object3D.add(this.mesh);
  }

  /**
   * Takes the outline of the stone standing above it.
   *
   * **Must be called after the gem has been cut from the same raster**, because
   * the gem packs its distance field into that canvas and this depends on it:
   * three reads `alphaMap` from the *green* channel, which is where the
   * thickness lives. So the shadow comes out densest where the letter is
   * thickest and fading at the strokes' edges — a soft shadow, for free, where
   * the silhouette alone would have given a hard-edged cut-out.
   */
  /** Matches the stone's size, so the two never come apart. */
  setHeightScale(scale: number): void {
    const wanted = Math.max(0.1, scale);
    if (this.heightScale === wanted) return;
    this.heightScale = wanted;
    if (this.lastRaster) this.cut(this.lastRaster);
  }

  cut(raster: GlyphRaster | undefined): boolean {
    if (!raster) return false;

    this.texture?.dispose();
    this.texture = new CanvasTexture(raster.canvas);
    filterForARMovement(this.texture);
    this.material.alphaMap = this.texture;
    this.material.needsUpdate = true;

    // Same correction as the gem: the quad holds the whole canvas, so it has to
    // be scaled up by the share of it the glyph fills, and shifted to centre.
    this.lastRaster = raster;
    const quad = (this.height * this.heightScale * raster.size) / raster.height;
    this.restScaleX = quad;
    this.restScaleY = quad * FORESHORTEN;

    const midX = (raster.minX + raster.maxX) / 2;
    const midY = (raster.minY + raster.maxY) / 2;
    this.restOffsetX = -((midX - raster.size / 2) / raster.size) * quad;
    this.restOffsetZ = ((midY - raster.size / 2) / raster.size) * quad * FORESHORTEN;
    this.applyPose();
    this.mesh.visible = true;
    return true;
  }

  /** Puts the shadow on the surface beneath a shape standing at `centre`. */
  placeUnder(centre: Vector3): void {
    this.object3D.position.set(centre.x, 0.003, centre.z + OFFSET);
  }

  /**
   * Follows the letter as it swells and hops.
   *
   * A shadow that stays put while the thing above it moves is worse than none:
   * the eye reads them as two separate objects and the illusion collapses. So
   * it grows with the letter, and as the letter rises it **shrinks and fades**
   * — which is what a shadow does when its object leaves the ground, and the
   * only cue that says "off the surface" rather than "further away".
   */
  followGem(lift: number, swell: number, solidity = 1): void {
    this.lift = Math.max(lift, 0);
    this.swell = swell;
    // A shadow is cast by something solid. While the letter is still dust
    // gathering into a shape there is nothing there to block the light, so the
    // shadow arrives with the body rather than ahead of it — and the moment the
    // letter becomes solid is the moment the floor under it goes dark, which is
    // the most ordinary and most convincing thing a real object does.
    this.solidity = Math.min(Math.max(solidity, 0), 1);
    this.applyPose();
  }

  private applyPose(): void {
    // Half a metre up is as far as the hop ever goes; the shadow is fully
    // shrunk well before that.
    const airborne = Math.min(this.lift / 0.14, 1);
    const spread = this.swell * (1 - airborne * 0.4);
    this.mesh.scale.set(this.restScaleX * spread, this.restScaleY * spread, 1);
    this.mesh.position.set(this.restOffsetX * spread, 0, this.restOffsetZ * spread);
    this.airborne = airborne;
  }

  show(seconds = 0.6): void {
    this.target = 1;
    this.fadeSeconds = seconds;
  }

  hide(seconds = 0.4): void {
    this.target = 0;
    this.fadeSeconds = seconds;
  }

  update(delta: number): void {
    if (this.visibility === this.target) {
      // Still nothing fading, but a hop changes how dark the shadow is, so the
      // early return cannot skip that.
      this.material.opacity =
        this.visibility * this.peak * (1 - this.airborne * 0.55) * (0.25 + this.solidity * 0.75);
      return;
    }
    const step = delta / Math.max(this.fadeSeconds, 0.01);
    const difference = this.target - this.visibility;
    this.visibility =
      Math.abs(difference) <= step ? this.target : this.visibility + Math.sign(difference) * step;
    this.material.opacity =
        this.visibility * this.peak * (1 - this.airborne * 0.55) * (0.25 + this.solidity * 0.75);
    this.mesh.visible = this.visibility > 0.002;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture?.dispose();
    this.object3D.removeFromParent();
  }
}
