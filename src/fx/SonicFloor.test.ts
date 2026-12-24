import { BufferGeometry, Material, Mesh, Points, ShaderMaterial, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { SonicFloor } from './SonicFloor';

describe('SonicFloor', () => {
  it('leaves nothing on the graphics card when the party is over', () => {
    const floor = new SonicFloor();
    const held = new Set<BufferGeometry | Material | Texture>();
    floor.object3D.traverse((node) => {
      if (!(node instanceof Mesh || node instanceof Points)) return;
      held.add(node.geometry as BufferGeometry);
      const material = node.material as ShaderMaterial;
      held.add(material);
      for (const { value } of Object.values(material.uniforms)) {
        if (value instanceof Texture) held.add(value);
      }
    });
    expect([...held].some((one) => one instanceof Texture)).toBe(true);

    const freed = new Set<unknown>();
    for (const one of held) {
      (one as Texture).addEventListener('dispose', () => freed.add(one));
    }
    floor.dispose();

    expect(freed.size).toBe(held.size);
  });
});
