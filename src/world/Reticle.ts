import { Group, Mesh, MeshBasicMaterial, RingGeometry, type Matrix4 } from 'three';
import type { Disposable } from '@/core/Disposable';

/**
 * The mark on the surface the scene will land on.
 *
 * Shown only while the studio is looking for somewhere to go, and while the
 * child is moving it. Once placed it disappears: a reticle that stays is a
 * cursor, and the child is not operating a tool — they are looking at a genie.
 *
 * Flat on the surface rather than facing the camera. Lying in the plane it
 * describes is what tells the child *this is that table*, where a billboarded
 * disc would read as a sticker on the screen.
 */
export class Reticle implements Disposable {
  readonly object3D = new Group();
  private readonly ring: Mesh;

  constructor() {
    // An open ring, not a filled disc: the child has to see the surface through
    // it to believe it is on the surface.
    const geometry = new RingGeometry(0.055, 0.075, 40);
    // `RingGeometry` stands upright; laying it down is what puts it on the floor.
    geometry.rotateX(-Math.PI / 2);
    this.ring = new Mesh(
      geometry,
      new MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.ring.renderOrder = 2;
    this.object3D.add(this.ring);
    this.object3D.visible = false;
    this.object3D.matrixAutoUpdate = false;
  }

  /** Puts the reticle on a surface, given a pose from the hit test. */
  showAt(pose: Matrix4): void {
    this.object3D.visible = true;
    this.object3D.matrix.copy(pose);
    this.object3D.matrixWorldNeedsUpdate = true;
  }

  hide(): void {
    this.object3D.visible = false;
  }

  dispose(): void {
    this.ring.geometry.dispose();
    (this.ring.material as MeshBasicMaterial).dispose();
    this.object3D.removeFromParent();
  }
}
