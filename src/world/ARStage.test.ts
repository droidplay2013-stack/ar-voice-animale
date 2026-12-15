import { describe, expect, it } from 'vitest';
import { Box3, Light, Mesh, Object3D, Vector3 } from 'three';
import { ARStage } from './ARStage';

/** Three.js builds scene graphs without a GPU, so this needs no WebGL context. */
/** The one mesh the stage is allowed to draw, wherever it hangs in the graph. */
function findShadow(stage: ARStage): Mesh | undefined {
  let found: Mesh | undefined;
  stage.position.traverse((child) => {
    if (!found && child instanceof Mesh) found = child;
  });
  return found;
}

describe('ARStage', () => {
  it('draws nothing the child cannot see in their own room', () => {
    const stage = new ARStage(1.6);

    // A backdrop, a platform or a sky would be composited over the camera feed
    // and destroy the illusion. Only the contact shadow is allowed.
    const meshes: Mesh[] = [];
    stage.scene.traverse((node) => {
      if (node instanceof Mesh) meshes.push(node);
    });

    expect(meshes).toHaveLength(1);
    expect(stage.scene.background).toBeNull();
    stage.dispose();
  });

  it('lights the scene, since a real room provides none to the renderer', () => {
    const stage = new ARStage(1.6);

    const lights = stage.scene.children.filter((child) => child instanceof Light);

    expect(lights.length).toBeGreaterThanOrEqual(2);
    stage.dispose();
  });

  it('stands the animal on the floor, in front of the viewer', () => {
    const stage = new ARStage(1.6);

    // `local-floor` puts y = 0 on the real floor and -Z straight ahead of where
    // the child was standing when the session opened.
    expect(stage.position.position.y).toBe(0);
    expect(stage.position.position.z).toBe(-1.6);
    expect(stage.position.position.x).toBe(0);
    stage.dispose();
  });

  it('parents the animal to the anchor, so re-placing it is one move', () => {
    const stage = new ARStage(2);
    const animal = new Object3D();

    stage.showAnimal(animal);
    stage.position.position.set(0.5, 0, -1);

    expect(stage.hasAnimal).toBe(true);
    expect(animal.parent).toBe(stage.position);
    expect(animal.getWorldPosition(new Vector3())).toEqual(new Vector3(0.5, 0, -1));
    stage.dispose();
  });

  it('keeps the contact shadow under a 55 cm animal rather than around the room', () => {
    const stage = new ARStage(1.6);

    const shadow = findShadow(stage);
    expect(shadow).toBeDefined();
    const size = new Box3().setFromObject(shadow as Mesh).getSize(new Vector3());

    expect(size.x).toBeLessThan(1);
    expect(size.z).toBeLessThan(1);
    stage.dispose();
  });

  it('takes the shadow with the animal when it walks, and still slides it for the light', () => {
    const stage = new ARStage(1.6);
    const shadow = findShadow(stage) as Mesh;
    const under = (): Vector3 => shadow.getWorldPosition(new Vector3());
    const start = under();

    // The dog trots 40 cm to its left and 20 cm forward.
    stage.setAnimalOffset(0.4, 0.2);
    expect(under().x - start.x).toBeCloseTo(0.4, 5);
    expect(under().z - start.z).toBeCloseTo(0.2, 5);

    // And the room's light still throws the shadow to one side *of the dog*,
    // rather than back to where the dog used to be: the two offsets compose.
    stage.lightFrom({ x: 1, y: 1, z: 0 }, 0.1);
    const lit = under();
    expect(lit.x).not.toBeCloseTo(start.x + 0.4, 5);
    expect(lit.z - start.z).toBeCloseTo(0.2, 5);
    stage.dispose();
  });

  it('releases its GPU buffers on teardown', () => {
    const stage = new ARStage(1.6);
    const shadow = findShadow(stage) as Mesh;
    let disposed = false;
    shadow.geometry.addEventListener('dispose', () => {
      disposed = true;
    });

    stage.dispose();

    expect(disposed).toBe(true);
    expect(stage.scene.children).toHaveLength(0);
  });
});
