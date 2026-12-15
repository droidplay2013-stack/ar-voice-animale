import type { Object3D, Scene } from 'three';
import type { Disposable } from '@/core/Disposable';

/**
 * The *content* of the 3D world, as opposed to the machinery that draws it.
 *
 * `WorldRenderer` knows how to render a scene; a `Stage` decides what is in one.
 * `PreviewStage` lights a virtual platform, `ARStage` puts the same animal on
 * the real floor. Swapping stages never touches the renderer, and `Game` only
 * ever calls the two methods below — which is what keeps the AR and non-AR
 * paths from growing two copies of the game loop.
 */
export interface Stage extends Disposable {
  readonly scene: Scene;
  /**
   * Puts the loaded animal into the world. Called once, whenever the model
   * finishes downloading — which may be before or after the stage is visible.
   */
  showAnimal(model: Object3D): void;
  /** Advance any animation owned by the stage. `delta` is in seconds. */
  update(delta: number): void;
}
