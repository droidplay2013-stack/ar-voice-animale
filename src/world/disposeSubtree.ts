import type { BufferGeometry, Material, Mesh, Object3D } from 'three';

/**
 * Frees GPU memory for every geometry and material below `root`.
 *
 * three.js does not garbage-collect GPU resources: dropping the last JavaScript
 * reference to a mesh leaves its buffers on the card until the context dies.
 * Every stage calls this on teardown.
 */
export function disposeSubtree(root: Object3D): void {
  root.traverse((node) => {
    const mesh = node as Partial<Mesh>;
    (mesh.geometry as BufferGeometry | undefined)?.dispose();
    const material = mesh.material as Material | Material[] | undefined;
    if (Array.isArray(material)) {
      for (const entry of material) entry.dispose();
    } else {
      material?.dispose();
    }
  });
}
