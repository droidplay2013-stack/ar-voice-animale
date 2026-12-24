import { Group, Mesh, Points, ShaderMaterial, Texture, type Material } from 'three';
import type { Disposable } from '@/core/Disposable';
import type { MusicPulse } from '@/audio/MusicAnalyser';
import { SonicFloorEffect } from './sonic/SonicFloorEffect.js';

/**
 * The dance floor: a pool of light on the ground that moves with the music.
 *
 * A thin adapter around `sonic/SonicFloorEffect.js`, ported whole from an
 * earlier project of this author's. Everything interesting — the ring of
 * spectrum bars, the beat waves, the light columns, the exposure curve that
 * stops it clipping to white — lives there. This file exists to give it the
 * three things the rest of the game insists on: a `Disposable`, an `object3D`,
 * and an `update(delta)` that takes a frame time rather than a clock.
 *
 * **Why it is a pool of light and not a platform.** The floor is perfectly flat
 * and never changes height, because real light falling on a real floor has no
 * thickness. Any vertical movement in it and the eye reads a painted rubber
 * sheet lying on the carpet instead of light landing on it. All the depth comes
 * from what stands *above* it — the columns, the sparks — which is depth the
 * eye believes because walking around changes the view of it.
 */

/**
 * The floor's own scale factor, on top of the effect's base scale of 2.4.
 *
 * 0.38 puts the arena at roughly 1.8 m across — a real dance floor on a real
 * carpet, which is what the effect was built for. The party goes on the ground,
 * not on a table: a child dances *in* this, standing at its edge, and a pool of
 * light small enough to fit on a desk is a coaster, not a floor.
 */
const FLOOR_SCALE = 0.38;

export class SonicFloor implements Disposable {
  readonly object3D: Group = new Group();

  private readonly effect: SonicFloorEffect;
  private clock = 0;

  constructor() {
    this.effect = new SonicFloorEffect();
    const root = this.effect.getObject();
    if (root) this.object3D.add(root);
    this.effect.setScale(FLOOR_SCALE);
  }

  /**
   * How big the floor is, in the same units the tuning panel uses elsewhere.
   *
   * Bounded, and the boundary never pulses: the arena is as fixed in the room
   * as a light hanging from the ceiling. Only what happens *inside* it moves.
   */
  setScale(scale: number): void {
    this.effect.setScale(FLOOR_SCALE * scale);
  }

  /** Matches the floor's brightness to the light in the child's actual room. */
  setRoomLight(intensity: number): void {
    this.effect.setEnvLight(intensity);
  }

  /** Feeds the frame's sound to the shaders. */
  update(delta: number, pulse: MusicPulse | undefined): void {
    // The effect keeps its own clock and derives a delta from successive calls,
    // so it wants accumulated seconds rather than the frame time the rest of
    // the game passes around.
    this.clock += delta;
    this.effect.update(this.clock, pulse);
  }

  dispose(): void {
    // The ported effect has no `dispose` of its own — it was written for a page
    // that only ever tore down by navigating away. A mode the child leaves and
    // re-enters would leak a floor's worth of geometry every time.
    //
    // The sparks are `Points`, not a `Mesh`, and the spectrum is a texture held
    // only by the shaders' uniforms: both were left behind on every visit, and
    // the renderer now outlives the mode, so nothing else would collect them.
    this.object3D.traverse((node) => {
      if (!(node instanceof Mesh || node instanceof Points)) return;
      node.geometry.dispose();
      for (const material of [node.material as Material | Material[]].flat()) {
        if (material instanceof ShaderMaterial) {
          for (const { value } of Object.values(material.uniforms)) {
            if (value instanceof Texture) value.dispose();
          }
        }
        material.dispose();
      }
    });
    this.object3D.clear();
    this.object3D.removeFromParent();
  }
}
