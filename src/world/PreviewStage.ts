import {
  CapsuleGeometry,
  ConeGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  Scene,
  SphereGeometry,
  type Object3D,
} from 'three';
import { createContactShadow } from './contactShadow';
import { clampSceneScale } from './sceneScale';
import { disposeSubtree } from './disposeSubtree';
import type { Stage } from './Stage';

const PLACEHOLDER_SPIN_RADIANS_PER_SECOND = 0.6;
const BOB_HEIGHT = 0.02;
const BOB_SPEED = 2.2;

/**
 * The non-AR 3D preview: the animal lit on an open dark stage.
 *
 * There is deliberately no platform. A disc big enough for the animal to stand
 * on reaches most of the way to the lens — the camera frames a box barely a
 * metre across — so it swallows the lower third of the frame and the preview
 * reads as a close-up of a floor. The animal is grounded by the same contact
 * shadow used in AR instead, which also makes the two modes look like one game.
 */
export class PreviewStage implements Stage {
  readonly scene = new Scene();
  private readonly placeholder: Group;
  private readonly baseHeight: number;
  private animal: Object3D | undefined;
  private elapsed = 0;

  /**
   * @param options.expectsAnimal whether an animal is coming at all.
   *
   * The placeholder exists so a slow download never leaves an empty stage, and
   * it is hidden the moment the real model arrives. In the guide's modes no
   * model is ever requested, so nothing ever hid it: the studio, the party and
   * the English quiz all ran with **a large brown dog turning over the scene**.
   * A placeholder for a thing that was never coming is not a placeholder.
   */
  constructor(options: { expectsAnimal?: boolean } = {}) {
    this.scene.add(...this.createLights());
    this.scene.add(createContactShadow({ radius: 0.34, opacity: 0.42 }));

    this.placeholder = this.createPlaceholderAnimal();
    this.baseHeight = this.placeholder.position.y;
    this.placeholder.visible = options.expectsAnimal ?? true;
    this.scene.add(this.placeholder);
  }

  /**
   * How big the whole scene stands, as a multiple of its designed size.
   *
   * **Written on the scene itself, and that is deliberate.** `Game` attaches
   * each mode's show straight to `scene` here — only the AR path re-parents
   * them onto an anchor — so a content group would have to be threaded through
   * five call sites to catch them all, and would still miss the sixth one added
   * next. A `Scene` is an `Object3D` like any other and scales like one.
   *
   * The lights are in it too, which costs nothing: a directional light is aimed
   * by the vector from its position to its target, and scaling both ends of
   * that vector leaves its direction exactly where it was.
   */
  setSceneScale(value: number): void {
    this.scene.scale.setScalar(clampSceneScale(value));
  }

  /**
   * Replaces the placeholder with a real model once it has loaded. If loading
   * fails the placeholder simply stays — a missing asset must never leave the
   * child staring at an empty room.
   */
  showAnimal(model: Object3D): void {
    this.animal = model;
    this.placeholder.visible = false;
    this.scene.add(model);
  }

  update(delta: number): void {
    this.elapsed += delta;
    // The real model is animated by AnimalAnimator; only the placeholder needs
    // this hand-rolled motion to prove the loop is running.
    if (this.animal) return;
    this.placeholder.rotation.y += delta * PLACEHOLDER_SPIN_RADIANS_PER_SECOND;
    this.placeholder.position.y = this.baseHeight + Math.sin(this.elapsed * BOB_SPEED) * BOB_HEIGHT;
  }

  dispose(): void {
    disposeSubtree(this.scene);
    this.scene.clear();
  }

  /**
   * Two lights only. A hemisphere light for soft ambient colour plus one
   * directional key light reads well on a phone and costs almost nothing.
   */
  private createLights(): Object3D[] {
    const ambient = new HemisphereLight(0xcfe9ff, 0x3a2b1c, 1.1);
    const key = new DirectionalLight(0xffffff, 1.7);
    key.position.set(1.6, 3.2, 2.4);
    return [ambient, key];
  }

  /** Deliberately crude: nobody should mistake this for the final dog. */
  private createPlaceholderAnimal(): Group {
    const group = new Group();
    const coat = new MeshStandardMaterial({ color: 0xd8a05a, roughness: 0.7 });
    const dark = new MeshStandardMaterial({ color: 0xa8703a, roughness: 0.7 });

    const body = new Mesh(new CapsuleGeometry(0.11, 0.2, 4, 12), coat);
    body.rotation.z = Math.PI / 2;
    body.position.y = 0.2;

    const head = new Mesh(new SphereGeometry(0.1, 20, 14), coat);
    head.position.set(0.2, 0.3, 0);

    const snout = new Mesh(new CapsuleGeometry(0.04, 0.06, 4, 10), dark);
    snout.rotation.z = Math.PI / 2;
    snout.position.set(0.31, 0.27, 0);

    const tail = new Mesh(new CapsuleGeometry(0.025, 0.1, 4, 8), coat);
    tail.rotation.z = -Math.PI / 4;
    tail.position.set(-0.19, 0.27, 0);

    group.add(body, head, snout, tail);
    for (const side of [-1, 1]) {
      const ear = new Mesh(new ConeGeometry(0.045, 0.09, 12), dark);
      ear.position.set(0.19, 0.38, side * 0.055);
      group.add(ear);

      for (const front of [-1, 1]) {
        const leg = new Mesh(new CapsuleGeometry(0.03, 0.12, 4, 8), dark);
        leg.position.set(front * 0.1, 0.08, side * 0.07);
        group.add(leg);
      }
    }

    return group;
  }
}
