import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, Group, Mesh, Object3D, Vector3 } from 'three';
import { prepareModel } from './ModelPreparer';

/** A 3-unit tall box whose origin sits at its centre, offset away from the world origin. */
function createOversizedModel(): Group {
  const group = new Group();
  const mesh = new Mesh(new BoxGeometry(2, 3, 1));
  mesh.position.set(5, 10, -4);
  group.add(mesh);
  return group;
}

function measure(model: Object3D): { size: Vector3; min: Vector3; centre: Vector3 } {
  const box = new Box3().setFromObject(model);
  return {
    size: box.getSize(new Vector3()),
    min: box.min.clone(),
    centre: box.getCenter(new Vector3()),
  };
}

describe('prepareModel', () => {
  it('scales any model to the requested real-world height', () => {
    const model = createOversizedModel();

    prepareModel(model, { heightMeters: 0.55 });

    expect(measure(model).size.y).toBeCloseTo(0.55, 5);
  });

  it('puts the feet on the ground plane', () => {
    const model = createOversizedModel();

    prepareModel(model, { heightMeters: 0.55 });

    // y = 0 is the plane the AR hit test reports; the model must rest on it.
    expect(measure(model).min.y).toBeCloseTo(0, 5);
  });

  it('centres the model on the X/Z origin', () => {
    const model = createOversizedModel();

    prepareModel(model, { heightMeters: 0.55 });

    const { centre } = measure(model);
    expect(centre.x).toBeCloseTo(0, 5);
    expect(centre.z).toBeCloseTo(0, 5);
  });

  it('reports the applied scale and the final size', () => {
    const model = createOversizedModel();

    const result = prepareModel(model, { heightMeters: 0.6 });

    expect(result.appliedScale).toBeCloseTo(0.2, 5);
    expect(result.size[1]).toBeCloseTo(0.6, 5);
  });

  it('applies a yaw offset for models that do not face +Z', () => {
    const model = createOversizedModel();

    prepareModel(model, { heightMeters: 1, yawOffsetDegrees: 90 });

    expect(model.rotation.y).toBeCloseTo(Math.PI / 2, 5);
    // Rotating swaps width and depth: the 2x1 footprint becomes 1x2.
    const { size } = measure(model);
    expect(size.x).toBeLessThan(size.z);
  });

  it('does not produce NaN transforms for geometry-less models', () => {
    const empty = new Group();

    const result = prepareModel(empty, { heightMeters: 0.55 });

    expect(result.appliedScale).toBe(1);
    expect(Number.isFinite(empty.position.y)).toBe(true);
  });
});
