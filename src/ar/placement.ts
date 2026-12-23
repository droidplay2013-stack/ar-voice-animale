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
): number {
  if (!Number.isFinite(distance) || distance <= 0) return 1;
  // Held inside the placeable range before anything is computed, so a hit the
  // device reported at thirty metres cannot produce a scene the size of a room.
  const near = limits ? Math.min(Math.max(distance, limits.min), limits.max) : distance;
  const ratio = near / DESIGNED_DISTANCE;
  // `ratio ** FOLLOW` rather than a lerp: distance is a ratio, so the response
  // has to be one too. Half the distance must undo twice the distance exactly,
  // and only a power does that — a linear blend leaves the two ends lopsided.
  return ratio ** FOLLOW;
}
