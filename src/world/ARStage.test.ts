import { describe, expect, it } from 'vitest';
import { Box3, Light, Matrix4, Mesh, Object3D, Quaternion, ShaderMaterial, Vector3 } from 'three';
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
    // and destroy the illusion. Two meshes are allowed and no more: the contact
    // shadow, and the pane that dims the room — which starts invisible, so an
    // adult who never asked for it sees the camera's own picture.
    const meshes: Mesh[] = [];
    stage.scene.traverse((node) => {
      if (node instanceof Mesh) meshes.push(node);
    });

    expect(meshes).toHaveLength(2);
    expect(meshes.filter((mesh) => mesh.visible)).toHaveLength(1);
    expect(stage.scene.background).toBeNull();
    stage.dispose();
  });

  it('darkens the room on request, and only on request', () => {
    // «اعتمها قليلا لتظهر الغبار السحري بوضوح» — the dust is not made brighter,
    // the room is made darker. So the pane has to be in the scene, under
    // everything, rather than a layer over the whole canvas, which would dim
    // the dust along with the table.
    const stage = new ARStage(1.6);
    // The first thing drawn, whatever else the scene holds — the contact shadow
    // is already negative, so the pane is found by sorting before even that.
    const pane = (): Mesh | undefined => {
      let found: Mesh | undefined;
      stage.scene.traverse((node) => {
        if (node instanceof Mesh && (!found || node.renderOrder < found.renderOrder)) found = node;
      });
      return found;
    };

    expect(pane()?.visible).toBe(false);

    stage.setCameraDim(0.4);
    expect(pane()?.visible).toBe(true);

    stage.setCameraDim(0);
    expect(pane()?.visible).toBe(false);
    stage.dispose();
  });

  it('darkens the simulated room too, or the dial cannot be judged on a laptop', () => {
    // **The one way the simulator used to differ from the phone.** `CameraDim`
    // draws at a render order far below everything with no depth test, because
    // in AR the camera feed sits *behind* a transparent canvas and the pane has
    // only that to darken. The simulated room is the stand-in for that feed —
    // and being opaque geometry at the default order, it painted straight over
    // the pane. The dimmer worked on the phone and did nothing on the desk,
    // which makes the control impossible to judge where it is being developed.
    const stage = new ARStage(1.6, { simulatedRoom: true });

    let pane: Mesh | undefined;
    stage.scene.traverse((node) => {
      if (node instanceof Mesh && node.material instanceof ShaderMaterial) {
        if ('uDim' in node.material.uniforms) pane = node;
      }
    });
    expect(pane).toBeDefined();

    // Every piece of the room, the grid included — three.js sorts by each
    // object's own order, not by its parent's.
    const room: Object3D[] = [];
    stage.scene.traverse((node) => {
      if (node !== pane && node.renderOrder < 0 && node !== stage.scene) room.push(node);
    });
    const backdrop = room.filter((node) => node.renderOrder < pane!.renderOrder);
    expect(backdrop.length).toBeGreaterThan(3);
    stage.dispose();
  });

  it('keeps the size it was given when the device sends the next pose', () => {
    // **The trap.** `followAnchor` replaces the anchor's whole matrix every
    // frame from the device's pose, because the pose genuinely moves — that
    // movement is the device refining where the table really is. A scale
    // written to `.scale` is part of that matrix, so it survived exactly one
    // frame: the slider moved, the scene jumped, and it was back.
    const stage = new ARStage(1.6);
    stage.setSceneScale(2);

    const pose = new Matrix4().makeTranslation(0.2, 0, -1.1);
    stage.followAnchor(pose);

    const scale = new Vector3();
    stage.position.matrix.decompose(new Vector3(), new Quaternion(), scale);
    expect(scale.x).toBeCloseTo(2, 5);
    // And the pose itself is still honoured: the scene is where the device says
    // the table is, at the size the adult asked for.
    const where = new Vector3();
    stage.position.matrix.decompose(where, new Quaternion(), new Vector3());
    expect(where.z).toBeCloseTo(-1.1, 5);
    stage.dispose();
  });

  it('re-sizes without waiting for another pose', () => {
    // A pinch happens between poses. If the scale were only composed when the
    // device sent a frame, the scene would lag the fingers by however long the
    // tracker takes to speak — and on a still phone being anchored, that can be
    // a long time.
    const stage = new ARStage(1.6);
    stage.followAnchor(new Matrix4().makeTranslation(0, 0, -1));

    stage.setSceneScale(0.5);

    const scale = new Vector3();
    stage.position.matrix.decompose(new Vector3(), new Quaternion(), scale);
    expect(scale.x).toBeCloseTo(0.5, 5);
    stage.dispose();
  });

  it('refuses a size there is nothing to see at', () => {
    const stage = new ARStage(1.6);

    stage.setSceneScale(500);

    expect(stage.currentSceneScale).toBeLessThanOrEqual(4);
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
