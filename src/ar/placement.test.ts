import { describe, expect, it } from 'vitest';
import {
  DESIGNED_DISTANCE,
  isFloorHit,
  isPlaceable,
  sceneScaleForDistance,
} from './placement';

const limits = { min: 0.25, max: 5 };

describe('isPlaceable', () => {
  it('accepts a table and a floor', () => {
    expect(isPlaceable(0.5, limits)).toBe(true);
    expect(isPlaceable(2.4, limits)).toBe(true);
  });

  it('rejects the hand holding the phone', () => {
    // A hit twenty centimetres away is not a surface anyone meant to draw on.
    expect(isPlaceable(0.2, limits)).toBe(false);
  });

  it('rejects the far wall', () => {
    expect(isPlaceable(6, limits)).toBe(false);
  });

  it('rejects a distance the device could not measure', () => {
    expect(isPlaceable(Number.NaN, limits)).toBe(false);
    expect(isPlaceable(Number.POSITIVE_INFINITY, limits)).toBe(false);
  });
});

describe('isFloorHit', () => {
  it('takes the carpet and refuses the table', () => {
    // A `local-floor` origin sits on the ground, so a floor reads near zero and
    // a desk around 0.75 m. The party wants the ground: a two-metre dance floor
    // draped over a dining table is a tablecloth, and no child can stand in it.
    expect(isFloorHit(0)).toBe(true);
    expect(isFloorHit(0.02)).toBe(true);
    expect(isFloorHit(0.75)).toBe(false);
  });

  it('allows for a thick rug or a slightly settled origin', () => {
    // Tracking rarely puts the origin exactly on the floor, and a low step or a
    // deep carpet is still somewhere to dance.
    expect(isFloorHit(0.3)).toBe(true);
    expect(isFloorHit(0.4)).toBe(false);
  });

  it('refuses a height that is not a number', () => {
    expect(isFloorHit(Number.NaN)).toBe(false);
    expect(isFloorHit(Number.POSITIVE_INFINITY)).toBe(false);
  });
});

/**
 * **Fitting the scene to the place it was put.**
 *
 * «يتم ضبط المشهد حسب الحجم المناسب للمكان». Two failures bracket this, and the
 * answer has to avoid both: a size proportional to distance is a sticker on the
 * glass, and a size fixed in metres is a speck on a floor three metres off.
 */
describe('how big the scene should stand where it was put', () => {
  it('changes nothing on the desk it was designed for', () => {
    // A fit that resized the scene on the table every size in the game was
    // chosen against would be a regression dressed up as a feature.
    expect(sceneScaleForDistance(DESIGNED_DISTANCE)).toBeCloseTo(1, 5);
  });

  it('grows what is put far away and shrinks what is put close', () => {
    // **It used to assert 1.5 and 0.7, and those were the fault.** The fit is a
    // guess about size, and one that could multiply the room by two and a half
    // on a raycast that missed a desk is not a guess, it is an override — see
    // `MOST_FIT`. The direction is what this is about and the direction is
    // unchanged; the magnitudes now stop where a nudge stops.
    const far = sceneScaleForDistance(2.7);
    const near = sceneScaleForDistance(0.3);

    expect(far).toBeGreaterThan(1);
    expect(far).toBeLessThanOrEqual(1.25);
    expect(near).toBeLessThan(1);
    expect(near).toBeGreaterThanOrEqual(0.8);
  });

  it('follows the distance only part of the way, so it is a thing and not a sticker', () => {
    // Three times as far away, and under three times as big: walking towards it
    // still makes it grow on the screen, which is the whole of what tells the
    // eye that it is an object in the room rather than a decal on the glass.
    const far = sceneScaleForDistance(DESIGNED_DISTANCE * 3);

    expect(far).toBeGreaterThan(1);
    expect(far).toBeLessThan(3);
  });

  it('answers half the distance with exactly the inverse of twice it', () => {
    // Distance is a ratio, so the response has to be one. A linear blend
    // between "fixed size" and "fixed on screen" leaves the two ends lopsided —
    // the near half and the far double stop being each other's undoing.
    const twice = sceneScaleForDistance(DESIGNED_DISTANCE * 2);
    const half = sceneScaleForDistance(DESIGNED_DISTANCE / 2);

    expect(twice * half).toBeCloseTo(1, 5);
  });

  it('keeps that symmetry at the ends, because the clamp is reciprocal', () => {
    // Both of these are past the band, so both come back as its ends — and the
    // ends must still undo each other, or the clamp has quietly turned an
    // honest ratio into two unrelated limits. `LEAST_FIT` is written as
    // `1 / MOST_FIT` for exactly this, and this is what would notice if anybody
    // typed a round number over it.
    const veryFar = sceneScaleForDistance(40, { min: 0.05, max: 40 });
    const veryNear = sceneScaleForDistance(0.05, { min: 0.05, max: 40 });

    expect(veryFar * veryNear).toBeCloseTo(1, 10);
  });

  it('is held inside the range a surface can be in', () => {
    const limits = { min: 0.25, max: 3 };

    // A hit the device reports at thirty metres is a mistake, not a room. Held
    // before the arithmetic, so it cannot produce a scene the size of a house.
    expect(sceneScaleForDistance(30, limits)).toBeCloseTo(
      sceneScaleForDistance(limits.max, limits),
      5,
    );
    expect(sceneScaleForDistance(0.01, limits)).toBeCloseTo(
      sceneScaleForDistance(limits.min, limits),
      5,
    );
  });

  it('answers one rather than nonsense for a distance that is not one', () => {
    expect(sceneScaleForDistance(Number.NaN)).toBe(1);
    expect(sceneScaleForDistance(0)).toBe(1);
    expect(sceneScaleForDistance(-2)).toBe(1);
  });
});

describe('the fit stays a nudge, not a second opinion', () => {
  /** The simulated room's own geometry: eye at 1.15 m, desk at 0.75 m, 0.75 m out. */
  const DESK_TAP = 0.98;
  const FLOOR_TAP = 3.36;
  const LIMITS = { min: 0.25, max: 5 } as const;

  it('leaves the desk it was designed for almost exactly alone', () => {
    const fitted = sceneScaleForDistance(DESK_TAP, LIMITS);
    expect(fitted).toBeGreaterThan(0.95);
    expect(fitted).toBeLessThan(1.15);
  });

  it('does not magnify the scene when the tap misses the desk', () => {
    // **The whole fault, in one number.** In the simulated room the desk is a
    // narrow target: four degrees high and the ray lands on the floor 3.4 m
    // away. Unclamped this returned 2.39, and three separate reports followed
    // from it — a genie at 2.4 m instead of 1, a dog two and a half times its
    // size, and «تعال» stopping it 1.07 m off instead of 0.45.
    const fitted = sceneScaleForDistance(FLOOR_TAP, LIMITS);
    expect(fitted).toBeLessThanOrEqual(1.25);
    // And the genie, who is placed a metre up and scaled with everything else,
    // stays within reach of a child holding the phone.
    expect(1 * fitted).toBeLessThan(1.3);
  });

  it('cannot shrink the scene to a speck either', () => {
    // A surface at the near end of the placeable range: a phone almost touching
    // a desk. The scene must stay something a child can see.
    expect(sceneScaleForDistance(LIMITS.min, LIMITS)).toBeGreaterThanOrEqual(0.8);
  });

  it('still answers further with larger and nearer with smaller, inside the band', () => {
    // The clamp must not flatten the whole response: between the ends the
    // guess still does its job, or the ends are all there is.
    const near = sceneScaleForDistance(0.7, LIMITS);
    const designed = sceneScaleForDistance(DESIGNED_DISTANCE, LIMITS);
    const far = sceneScaleForDistance(1.3, LIMITS);

    expect(near).toBeLessThan(designed);
    expect(far).toBeGreaterThan(designed);
    expect(designed).toBeCloseTo(1, 5);
  });
});
