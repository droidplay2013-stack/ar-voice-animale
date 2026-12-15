import { describe, expect, it } from 'vitest';
import { Light, Mesh, type BufferGeometry } from 'three';
import { PreviewStage } from './PreviewStage';

/** Three.js builds scene graphs without a GPU, so this needs no WebGL context. */
describe('PreviewStage', () => {
  it('lights the scene', () => {
    const stage = new PreviewStage();

    const lights = stage.scene.children.filter((child) => child instanceof Light);

    expect(lights.length).toBeGreaterThanOrEqual(2);
    stage.dispose();
  });

  it('keeps the visible geometry within AR scale (under one metre tall)', () => {
    const stage = new PreviewStage();

    // Lights are excluded on purpose: only what the child sees has to be to scale.
    let maxY = 0;
    stage.scene.traverse((node) => {
      if (node instanceof Mesh) maxY = Math.max(maxY, node.position.y);
    });

    expect(maxY).toBeGreaterThan(0);
    expect(maxY).toBeLessThan(1);
    stage.dispose();
  });

  it('draws nothing wide enough to reach the lens', () => {
    const stage = new PreviewStage();

    // The camera frames a box barely a metre across and sits ~1 m away, so a
    // ground plane sized for the animal to stand on crosses the bottom of the
    // frame and the preview reads as a close-up of a floor. The animal is
    // grounded by a contact shadow instead — see the AR stage, which does the
    // same thing so both modes look like one game.
    let widest = 0;
    stage.scene.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      node.geometry.computeBoundingSphere();
      widest = Math.max(widest, node.geometry.boundingSphere?.radius ?? 0);
    });

    expect(widest).toBeLessThan(0.5);
    stage.dispose();
  });

  it('animates deterministically from the frame delta', () => {
    const stage = new PreviewStage();
    const placeholder = stage.scene.children[stage.scene.children.length - 1];
    const startRotation = placeholder?.rotation.y ?? 0;

    stage.update(1);

    expect(placeholder?.rotation.y).toBeGreaterThan(startRotation);
    stage.dispose();
  });

  it('releases every geometry on dispose', () => {
    const stage = new PreviewStage();
    const geometries: BufferGeometry[] = [];
    stage.scene.traverse((node) => {
      if (node instanceof Mesh) geometries.push(node.geometry as BufferGeometry);
    });
    let disposed = 0;
    for (const geometry of geometries) {
      geometry.addEventListener('dispose', () => {
        disposed += 1;
      });
    }

    stage.dispose();

    expect(geometries.length).toBeGreaterThan(0);
    expect(disposed).toBe(geometries.length);
    expect(stage.scene.children).toHaveLength(0);
  });
});
