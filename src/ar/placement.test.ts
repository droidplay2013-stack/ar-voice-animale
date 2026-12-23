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
    const far = sceneScaleForDistance(2.7);
    const near = sceneScaleForDistance(0.3);

    expect(far).toBeGreaterThan(1.5);
    expect(near).toBeLessThan(0.7);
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
