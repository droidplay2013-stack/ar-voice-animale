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
