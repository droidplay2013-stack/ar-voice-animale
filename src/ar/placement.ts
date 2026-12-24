import { Matrix4, Vector4, type Camera, type Vector3 } from 'three';

/**
 * The arithmetic of putting a scene on a real surface.
 *
 * Pure functions, deliberately separate from the WebXR plumbing: these are the
 * decisions worth arguing about — how near is too near, how far is a wall, how
 * big should a scene be on a table — and they are the ones that cannot be tested
 * on a laptop unless they are kept free of the device.
 */

export interface PlacementLimits {
  /** Metres. Closer than this and the hit is the child's own hand. */
  readonly min: number;
  /** Metres. Further than this and the hit is a wall, not a table or a floor. */
  readonly max: number;
}

/**
 * Whether a surface at this distance is worth placing on.
 *
 * A hit five metres away is a wall on the far side of the room; a hit twenty
 * centimetres away is the hand holding the phone. Neither is where a child
 * meant to put a genie.
 */
export function isPlaceable(distance: number, limits: PlacementLimits): boolean {
  return Number.isFinite(distance) && distance >= limits.min && distance <= limits.max;
}

/**
 * How high above the floor a hit may be and still count as the floor.
 *
 * A `local-floor` reference space puts its origin on the ground, so a carpet
 * reads near zero and a table reads around 0.75 m. Thirty-five centimetres sits
 * between the two with room for a thick rug, a low step, or a reference space
 * that settled slightly off.
 */
export const FLOOR_CEILING = 0.35;

/**
 * Whether a hit is the actual floor rather than the furniture.
 *
 * The studio wants a desk — the genie is a small creature standing on the
 * child's table. The party wants the ground: a two-metre dance floor draped
 * over a dining table is not a dance floor, it is a tablecloth, and the child
 * cannot stand in it.
 *
 * Heights come from a `local-floor` space. When only `local` is available the
 * origin is wherever the phone started, which is usually chest height, so this
 * would reject everything — callers must skip the test rather than trust it,
 * and `hasFloorOrigin` is how they know.
 */
export function isFloorHit(height: number, ceiling = FLOOR_CEILING): boolean {
  return Number.isFinite(height) && height <= ceiling;
}

/**
 * The distance the scene's real size was designed around, in metres.
 *
 * A child at their own desk, phone in hand, pointing at the table in front of
 * them. That is the setting `ar.fallbackPlacementDistance` and every size in
 * `gameConfig` were chosen against, so it is the distance at which the fit must
 * come out as exactly the designed size and change nothing.
 */
export const DESIGNED_DISTANCE = 0.9;

/**
 * How much of the difference in distance the size follows.
 *
 * **Not all of it, which would be the sticker.** Scaling in proportion to
 * distance keeps a thing the same size on screen wherever it is put, and a
 * genie that is the same size on screen from every distance is a sticker stuck
 * to the glass rather than an object on a table — the note on `placeOn` has
 * said so since the scene was first placed, and it is still true.
 *
 * But keeping the real size at every distance has its own failure, and it is
 * the one that gets reported: a half-metre scene dropped on the floor three
 * metres away is a speck, and the same scene on a desk thirty centimetres from
 * the lens runs off both edges of the screen.
 *
 * So the size follows the distance **part of the way**. Two thirds: far enough
 * that a floor three metres off gets a scene that can be seen, short enough
 * that walking towards it still makes it grow, which is the whole of what tells
 * the eye it is a thing in the room.
 */
const FOLLOW = 0.66;

/**
 * The most and least the guess is allowed to change the scene.
 *
 * **Measured, after all three of the reports below turned out to be one fault.**
 * In the simulated room the desk is a narrow target: aim four degrees above it
 * and the ray sails past onto the floor 3.4 metres away. Unclamped, the fit
 * then returns 2.39 — and every symptom follows from that one number.
 *
 *   «فوفو عالي جدا»  — he is placed a metre up, and a metre times 2.39 is
 *                      2.4 metres: above the head of the child holding the
 *                      phone.
 *   «الكلب مكانه خاطئ وبعيد» — a scene two and a half times its designed size,
 *                      and on the floor rather than the desk that was aimed at.
 *   «يأتي بشكل خاطئ» — the gap the dog stops at is in scene units, so «تعال»
 *                      leaves it 1.07 metres off instead of 0.45.
 *
 * Nothing downstream was wrong. The fit is a guess about *size*, and a guess
 * that can multiply the room by two and a half is not a fit — it is a second
 * opinion about the scale, overruling a designed size on the strength of a
 * raycast that missed.
 *
 * So it stays a nudge: enough to keep a desk a hand's width nearer or further
 * from looking wrong, and not enough to turn a toy dog into a pony. Past the
 * ends the child's own pinch takes over, which is theirs to move and is
 * remembered.
 *
 * **Reciprocal on purpose: 0.8 is exactly 1 / 1.25.** The response is a power
 * of a ratio precisely so that half the distance undoes twice the distance, and
 * a clamp with lopsided ends would break that symmetry at the ends — the near
 * half and the far double would stop being each other's undoing the moment
 * either of them reached a limit. Keeping the band reciprocal keeps the whole
 * function, clamp included, an honest ratio.
 */
const MOST_FIT = 1.25;

/**
 * The same end for a genie and a letter, who may follow the distance further.
 *
 * The band above is about the dog: an animal has a size everybody knows, and
 * one that doubles is a pony. A letter has no size to betray. Held to the dog's
 * quarter, on a floor three metres off it was a speck: «في باقي الفقرات
 * التموضع يكون احيانا صغير جدا».
 */
export const MOST_LETTER_FIT = 2;

/**
 * A first guess at how big the scene should stand, from how far away it is.
 *
 * «يتم ضبط المشهد حسب الحجم المناسب للمكان» — a guess, and only that: whoever
 * is looking at the result overrules it the instant they pinch or move the
 * slider, and this is never asked again after they have.
 *
 * Returns a multiple of the designed size. One at the designed distance, by
 * construction: a fit that changed the scene on the desk it was built for would
 * be a regression dressed as a feature.
 */
export function sceneScaleForDistance(
  distance: number,
  limits?: { readonly min: number; readonly max: number },
  most = MOST_FIT,
): number {
  if (!Number.isFinite(distance) || distance <= 0) return 1;
  // Held inside the placeable range before anything is computed, so a hit the
  // device reported at thirty metres cannot produce a scene the size of a room.
  const near = limits ? Math.min(Math.max(distance, limits.min), limits.max) : distance;
  const ratio = near / DESIGNED_DISTANCE;
  // `ratio ** FOLLOW` rather than a lerp: distance is a ratio, so the response
  // has to be one too. Half the distance must undo twice the distance exactly,
  // and only a power does that — a linear blend leaves the two ends lopsided.
  //
  // Clamping the *answer* rather than narrowing the placeable range, because
  // the range is about where a surface may be tapped at all — five metres is a
  // real floor across a real room, and refusing it would be refusing the tap.
  // It is only the size that must not run away with it.
  return Math.min(most, Math.max(1 / most, ratio ** FOLLOW));
}

/** Reused, so asking what the phone can see allocates nothing. */
const LENS = new Matrix4();
const FOOT = new Vector4();
const RISE = new Vector4();

/**
 * The spot, and one metre straight up from it, as the lens sees them.
 *
 * A point `h` metres above the spot is `FOOT + h * RISE`. It is drawn at `x / w`
 * and `y / w`, and its `w` is how far in front of the phone it is.
 */
function look(camera: Camera, spot: Vector3): void {
  LENS.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  FOOT.set(spot.x, spot.y, spot.z, 1).applyMatrix4(LENS);
  RISE.set(0, 1, 0, 0).applyMatrix4(LENS);
}

/**
 * How high above a spot something may stand before it passes a given height in
 * the picture, in metres.
 *
 * `share` is counted the way the screen is: 0 is its middle and 1 its top edge.
 * The answer is in the room rather than on the glass, because that is what a
 * scene standing in the room has to be told.
 *
 * **The question every fixed height forgot to ask.** A phone pointed at a desk
 * an arm's length away sees about a third of a metre above it, and at a floor
 * two metres off it sees well over a metre. Any one number is wrong for one of
 * them.
 */
export function roomAbove(camera: Camera, spot: Vector3, share: number): number {
  look(camera, spot);
  // `(foot.y + h * rise.y) / (foot.w + h * rise.w) = share`, solved for `h`.
  const climb = RISE.y - share * RISE.w;
  // Looking nearly straight up, going higher never gets there.
  if (climb <= 0) return Infinity;
  return Math.max(0, (share * FOOT.w - FOOT.y) / climb);
}

/**
 * How many metres across the picture is, level with something standing so high
 * above the spot.
 *
 * Level with it and not with the spot: what floats above a table is nearer to a
 * phone looking down on it than the table is, and on an upright phone that is
 * the difference between a whole genie and half of one.
 */
export function roomAcross(camera: Camera, spot: Vector3, height: number): number {
  look(camera, spot);
  const away = Math.max(0, FOOT.w + height * RISE.w);
  return (2 * away) / (camera.projectionMatrix.elements[0] as number);
}

/** How high a genie and a letter hover in the letters' scenes, more or less. */
const LETTERS_HOVER = 0.15;
/**
 * What the letters' scenes need across, in metres at the designed size: the
 * question, which is a genie and a letter, and then the answer, when a picture
 * of the word comes to stand beside them.
 *
 * Both are twice the longer side, because the tapped spot is in the middle of
 * the picture. The second is what the preview frames for the same scene.
 */
const QUESTION_WIDTH = 0.6;
const ANSWER_WIDTH = 0.72;

/**
 * How big a genie and a letter should stand where they were put.
 *
 * On a desk, the size they were designed at. On a floor across the room they
 * grow for as long as everything still to come fits in the picture. And the
 * genie is never cut in half by the edge of an upright phone.
 */
export function sceneScaleForLetters(
  camera: Camera,
  spot: Vector3,
  distance: number,
  limits?: PlacementLimits,
): number {
  const across = roomAcross(camera, spot, LETTERS_HOVER);
  const grown = Math.min(
    sceneScaleForDistance(distance, limits, MOST_LETTER_FIT),
    across / ANSWER_WIDTH,
  );
  return Math.min(
    Math.max(sceneScaleForDistance(distance, limits), grown),
    across / QUESTION_WIDTH,
  );
}
