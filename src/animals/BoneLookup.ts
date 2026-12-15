import type { Object3D } from 'three';

/**
 * Finds a bone by the name it has **in the source file**.
 *
 * `GLTFLoader` does not keep node names verbatim: characters reserved by the
 * animation binding syntax — `[ ] . : /` — are stripped, so a Maya export named
 * `jaw_jnt.41_39` arrives in the scene graph as `jaw_jnt41_39`. Config should be
 * able to quote the name as the modelling tool shows it, so the lookup tries, in
 * order:
 *
 *  1. the exact name,
 *  2. the same name with reserved characters removed (what the loader produced),
 *  3. the part before the first `.`, matched as a prefix — which survives the
 *     numeric suffixes exporters append when a rig is re-exported.
 */
export function findBone(root: Object3D, name: string): Object3D | undefined {
  const exact = root.getObjectByName(name);
  if (exact) return exact;

  const sanitized = sanitize(name);
  const bySanitized = root.getObjectByName(sanitized);
  if (bySanitized) return bySanitized;

  const stem = sanitize(name.split('.')[0] ?? '');
  if (stem.length < 3) return undefined;

  let match: Object3D | undefined;
  root.traverse((node) => {
    if (!match && node.name.startsWith(stem)) match = node;
  });
  return match;
}

/** Bone names containing `text`, to make a misconfigured rig easy to fix. */
export function listBonesMatching(root: Object3D, text: string): string[] {
  const needle = text.toLowerCase();
  const names: string[] = [];
  root.traverse((node) => {
    if (node.name.toLowerCase().includes(needle)) names.push(node.name);
  });
  return names;
}

function sanitize(name: string): string {
  return name.replace(/\s/g, '_').replace(/[[\]./:]/g, '');
}
