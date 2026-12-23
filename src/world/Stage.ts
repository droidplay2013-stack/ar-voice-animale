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
  /**
   * How big the whole scene stands, as a multiple of its designed size.
   *
   * **On the interface, so no mode has to know about it.** The size used to be
   * applied inside the drawing studio's own group, which is why the dial did
   * nothing in the dog's mode, nothing in either letter quiz and nothing in the
   * party. Asked of the stage instead, it reaches whatever is standing on the
   * stage — including any mode written later, which gets it for nothing.
   *
   * Each stage answers it in its own terms: `ARStage` composes it into the
   * anchor that follows the tapped surface, `PreviewStage` on to its scene.
   */
  setSceneScale(value: number): void;
}
