import { describe, expect, it } from 'vitest';
import { isFloorHit, isPlaceable } from './placement';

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
