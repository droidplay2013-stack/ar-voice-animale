import {
  BoxGeometry,
  DirectionalLight,
  DoubleSide,
  GridHelper,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Scene,
  Matrix4,
  Vector3,
  type Object3D,
} from 'three';
import { castShadowFrom, createContactShadow } from './contactShadow';
import { CameraDim } from '@/fx/CameraDim';
import { disposeSubtree } from './disposeSubtree';
import { clampSceneScale, DEFAULT_SCENE_SCALE } from './sceneScale';
import type { Stage } from './Stage';

export interface ARStageOptions {
  /**
   * Draw a reference room: a floor grid and a couple of blocks.
   *
   * **Development only**, for the simulated device — on a phone the room is
   * already there, and drawing another one over it destroys the illusion the
   * rest of this class exists to protect.
   */
  readonly simulatedRoom?: boolean;
}

/**
 * The world as seen through the camera: no platform, no backdrop, no sky —
 * anything the stage draws that the child cannot see in their room breaks the
 * illusion instantly.
 *
 * Phase 2 stands the animal a fixed distance in front of where the session
 * started. `local-floor` puts y = 0 on the real floor, so only the distance is
 * a guess; phase 3 replaces that guess with a hit test and this class keeps its
 * shape — the anchor simply gets moved by the placement controller.
 */
/**
 * Where the simulated room is drawn: under `CameraDim`'s own order.
 *
 * One below it, not an arbitrary deeper number, so that the two stay legibly
 * adjacent — this is a backdrop sitting directly behind a pane.
 */
const BEHIND_THE_DIMMER = -10001;

export class ARStage implements Stage {
  readonly scene = new Scene();

  /** The dark pane over the camera picture. Off until an adult asks for it. */
  private readonly dimmer = new CameraDim();
  /** Everything that stands on the floor hangs off this, so re-placing is one move. */
  private readonly anchor = new Group();
  private animal: Object3D | undefined;
  /** Kept, so the room's light can move it. */
  private readonly shadow = createContactShadow();
  /**
   * Carries the shadow to wherever the animal has walked.
   *
   * Two separate offsets act on one shadow and they must not fight over the
   * same property: the light slides the shadow *within* this pivot, and this
   * pivot follows the animal across the floor. A dog that walks away from its
   * own shadow stops being in the room instantly.
   */
  private readonly shadowPivot = new Group();
  /**
   * How big the whole scene stands. See `sceneScale`.
   *
   * Held as a number rather than left on the anchor's `scale`, because
   * `followAnchor` replaces the anchor's whole matrix every frame from the
   * device's pose. A scale written to `.scale` survived exactly until the next
   * frame — the slider moved, the scene jumped, and it was back.
   */
  private sceneScale = DEFAULT_SCENE_SCALE;
  /** Reused, so following the anchor allocates nothing. */
  private readonly scaleVector = new Vector3();
  /** The last pose the device gave, kept so a new scale can be re-composed. */
  private readonly pose = new Matrix4();

  constructor(distanceMeters: number, options: ARStageOptions = {}) {
    this.scene.add(...createLights());
    // Its place in this list does not matter: it carries a render order of its
    // own and is drawn before everything. See `CameraDim`.
    this.scene.add(this.dimmer.mesh);
    if (options.simulatedRoom) this.scene.add(createReferenceRoom());

    // -Z is straight ahead of the viewer at session start, by definition of the
    // reference space. y = 0 is the floor they are standing on.
    this.anchor.position.set(0, 0, -distanceMeters);
    this.shadowPivot.add(this.shadow);
    this.anchor.add(this.shadowPivot);
    this.scene.add(this.anchor);
  }

  /**
   * Puts the shadow where the room's light would cast it.
   *
   * `direction` points towards the light. `height` is how far above the
   * surface the thing throwing the shadow floats — the genie hovers, so its
   * shadow should not sit under its feet.
   */
  lightFrom(direction: { x: number; y: number; z: number }, height: number): void {
    castShadowFrom(this.shadow, direction, height);
  }

  /**
   * Tells the stage where the animal has walked to, in metres from the anchor,
   * so the shadow goes with it.
   */
  setAnimalOffset(x: number, z: number): void {
    this.shadowPivot.position.set(x, 0, z);
  }

  /**
   * How far to darken the camera picture, 0 to 1.
   *
   * The dust is drawn at a fixed brightness and cannot simply be turned up
   * without becoming a smear, so a bright room is dealt with from the other
   * side: the room goes down and the dust stands out by contrast.
   */
  setCameraDim(value: number): void {
    this.dimmer.dim = value;
  }

  /**
   * How big the whole scene stands, as a multiple of its designed size.
   *
   * At the stage, so it reaches every mode: the dog, both letter quizzes, the
   * drawing studio and the party all stand on this anchor, and none of them has
   * to know the scale exists. A mode added later gets it for nothing.
   */
  setSceneScale(value: number): void {
    this.sceneScale = clampSceneScale(value);
    if (this.anchor.matrixAutoUpdate) this.anchor.scale.setScalar(this.sceneScale);
    else this.applyAnchorMatrix();
  }

  get currentSceneScale(): number {
    return this.sceneScale;
  }

  /** Where the scene stands, in reference-space metres. */
  get position(): Group {
    return this.anchor;
  }

  /**
   * Puts the scene on a real surface, from a pose the device keeps corrected.
   *
   * Called every frame while anchored, because the pose genuinely moves: that
   * movement is the device refining where the table really is, and following it
   * is precisely what stops the scene sliding around the room.
   */
  followAnchor(pose: Matrix4): void {
    this.anchor.matrixAutoUpdate = false;
    this.pose.copy(pose);
    this.applyAnchorMatrix();
  }

  /**
   * The device's pose with the scene's own scale composed onto it.
   *
   * Kept apart from `followAnchor` because the scale can change between poses —
   * a pinch mid-session, say — and the last pose then has to be re-applied with
   * the new scale rather than waiting for the device to send another one.
   */
  private applyAnchorMatrix(): void {
    this.anchor.matrix.copy(this.pose).scale(this.scaleVector.setScalar(this.sceneScale));
    this.anchor.matrixWorldNeedsUpdate = true;
  }

  /**
   * Moves the ground away from the reference space's origin.
   *
   * Zero for a `local-floor` session, where the origin already *is* the floor.
   * On a plain `local` session the origin is wherever the device was held when
   * the session opened, so the ground has to be assumed to be a person's height
   * below it — otherwise the animal stands in mid-air at chest level.
   */
  setFloorOffset(metres: number): void {
    this.anchor.position.y = -metres;
  }

  showAnimal(model: Object3D): void {
    this.animal = model;
    this.anchor.add(model);
  }

  get hasAnimal(): boolean {
    return this.animal !== undefined;
  }

  update(): void {
    // Nothing yet: in AR the camera moves, not the stage. Phase 3 anchors this
    // to a detected surface, phase 6 gives the animal somewhere to walk.
  }

  dispose(): void {
    this.dimmer.dispose();
    disposeSubtree(this.scene);
    this.scene.clear();
    this.animal = undefined;
  }
}

/**
 * Lighting that has to agree with a room nobody has measured.
 *
 * A neutral hemisphere light plus one soft key from above is the safest guess
 * for an unknown interior; `light-estimation` (already an optional feature on
 * the session) replaces the guess with the room's real light in a later phase.
 */
function createLights(): Object3D[] {
  const ambient = new HemisphereLight(0xffffff, 0x9a8f83, 2.0);
  const key = new DirectionalLight(0xfff4e6, 1.1);
  key.position.set(0.8, 3, 1.2);
  return [ambient, key];
}

/**
 * A stand-in for the room, for the simulated device only.
 *
 * Two jobs. The obvious one: without something fixed to move against, walking
 * around in the simulator looks like nothing is happening, because the animal
 * is the only thing on screen and it sits still by design.
 *
 * The less obvious one, and the reason for the walls: **scale**. A floor grid
 * and a couple of low blocks give the eye nothing of known size to measure
 * against, and a room with no measurable height reads as a doll's house seen
 * from above — the animal looks tiny and the viewer feels far too tall. Objects
 * at heights a person knows by heart (a table, a chair, a doorway, a ceiling)
 * fix the scale immediately, because they can only be one size.
 */
/**
 * The room the simulator stands in, in place of a camera picture.
 *
 * **Drawn before the dimmer, which is the whole point.** `CameraDim` carries a
 * render order far below everything and no depth test, because in AR the camera
 * feed is composited *behind* a transparent canvas and the dark pane has only
 * that to darken. On the simulated device there is no feed — this is the
 * picture — and being opaque geometry at the default order, it painted straight
 * over the pane. So the dimmer did nothing on the laptop and everything on the
 * phone, which is exactly the difference «اجعل المحاكي مثل ar الاندرويد» names:
 * a control cannot be judged on a machine where it has no effect.
 *
 * Put below the pane, the order becomes the phone's order — room, then the
 * dark over it, then every lit thing the game draws at full strength.
 */
function createReferenceRoom(): Object3D {
  const room = new Group();
  room.add(new GridHelper(8, 32, 0x4f7fa8, 0x2a4258));
  // Everything in it, grid included, and set on each node: three.js sorts by
  // each object's own `renderOrder`, not by its parent's.
  room.traverse((node) => {
    node.renderOrder = BEHIND_THE_DIMMER;
  });

  const surface = new MeshStandardMaterial({ color: 0x2f4a63, roughness: 0.92 });
  const wall = new MeshStandardMaterial({
    color: 0x24384b,
    roughness: 1,
    side: DoubleSide,
  });

  // Two walls meeting in a corner, at ceiling height, far enough back not to
  // crowd the animal.
  const CEILING = 2.5;
  const ROOM = 7;
  for (const [x, z, rotation] of [
    [0, -ROOM / 2, 0],
    [-ROOM / 2, 0, Math.PI / 2],
  ] as const) {
    const panel = new Mesh(new PlaneGeometry(ROOM, CEILING), wall);
    panel.position.set(x, CEILING / 2, z);
    panel.rotation.y = rotation;
    room.add(panel);
  }

  // A student's desk directly in front, which is what the studio is designed to
  // stand on, plus a doorway for scale. The desk's numbers match the ones the
  // simulator hit-tests against — they are two views of the same furniture.
  for (const [x, z, width, height, depth] of [
    [0, -0.75, 1.12, 0.75, 0.56],
    [2.4, -3.3, 0.9, 2.05, 0.12],
  ] as const) {
    const box = new Mesh(new BoxGeometry(width, height, depth), surface);
    box.position.set(x, height / 2, z);
    room.add(box);
  }

  // Again, because the walls and the furniture were added after the first pass.
  room.traverse((node) => {
    node.renderOrder = BEHIND_THE_DIMMER;
  });

  return room;
}
