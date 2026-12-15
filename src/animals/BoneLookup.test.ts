import { describe, expect, it } from 'vitest';
import { Bone, Object3D } from 'three';
import { findBone, listBonesMatching } from './BoneLookup';

function createRig(...names: string[]): Object3D {
  const root = new Object3D();
  for (const name of names) {
    const bone = new Bone();
    bone.name = name;
    root.add(bone);
  }
  return root;
}

describe('findBone', () => {
  it('finds a bone by its exact name', () => {
    const root = createRig('jaw_jnt');

    expect(findBone(root, 'jaw_jnt')?.name).toBe('jaw_jnt');
  });

  it('finds the bone under the name GLTFLoader gave it', () => {
    // The file says `jaw_jnt.41_39`; the loader strips the dot.
    const root = createRig('jaw_jnt41_39');

    expect(findBone(root, 'jaw_jnt.41_39')?.name).toBe('jaw_jnt41_39');
  });

  it('still finds the bone after a re-export changed the numeric suffix', () => {
    const root = createRig('spine_jnt7', 'jaw_jnt99_12');

    expect(findBone(root, 'jaw_jnt.41_39')?.name).toBe('jaw_jnt99_12');
  });

  it('returns nothing when the rig has no such bone', () => {
    const root = createRig('spine_jnt', 'tail_jnt');

    expect(findBone(root, 'jaw_jnt.41_39')).toBeUndefined();
  });

  it('refuses to guess from a stem too short to be meaningful', () => {
    const root = createRig('abdomen');

    expect(findBone(root, 'a.1')).toBeUndefined();
  });

  it('lists candidates so a misconfigured rig can be fixed quickly', () => {
    const root = createRig('jaw_jnt41_39', 'L_jaw_muscle', 'tail_1');

    expect(listBonesMatching(root, 'jaw')).toEqual(['jaw_jnt41_39', 'L_jaw_muscle']);
  });
});
