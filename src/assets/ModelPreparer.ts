import { Box3, MathUtils, Vector3, type Object3D } from 'three';

export interface PreparedModel {
  /** Uniform scale that was applied to reach the requested real-world height. */
  readonly appliedScale: number;
  /** Size in metres after scaling: [width, height, depth]. */
  readonly size: readonly [number, number, number];
}

/**
 * Downloaded models arrive in arbitrary units, orientations and pivots — one is
 * 3 units tall with its origin at the hips, the next is 0.02 units tall centred
 * on its nose. Placing such a model in AR unchanged looks absurd.
 *
 * This normalises any model to one contract the rest of the game can rely on:
 *
 *   - exactly `heightMeters` tall,
 *   - centred on the X/Z origin,
 *   - **feet resting on y = 0**, which is the plane the AR hit test gives us.
 *
 * Pure geometry, no renderer, no GPU — which is why it is unit-tested.
 */
export function prepareModel(
  model: Object3D,
  options: { heightMeters: number; yawOffsetDegrees?: number },
): PreparedModel {
  if (options.yawOffsetDegrees) {
    model.rotation.y += MathUtils.degToRad(options.yawOffsetDegrees);
  }
  model.updateMatrixWorld(true);

  const box = new Box3().setFromObject(model);
  // An empty box (no renderable geometry at all) has min = +Infinity: scaling or
  // centring against it would push the model to an infinite coordinate. Leave
  // such a model exactly where it is and let the caller notice the zero size.
  if (box.isEmpty()) {
    return { appliedScale: 1, size: [0, 0, 0] };
  }

  const size = box.getSize(new Vector3());
  // A flat model would divide by zero; keep its scale instead.
  const appliedScale = size.y > 0 ? options.heightMeters / size.y : 1;
  model.scale.multiplyScalar(appliedScale);
  model.updateMatrixWorld(true);

  const scaledBox = new Box3().setFromObject(model);
  const centre = scaledBox.getCenter(new Vector3());
  model.position.x -= centre.x;
  model.position.z -= centre.z;
  model.position.y -= scaledBox.min.y;
  model.updateMatrixWorld(true);

  const finalSize = new Box3().setFromObject(model).getSize(new Vector3());
  return {
    appliedScale,
    size: [finalSize.x, finalSize.y, finalSize.z],
  };
}
