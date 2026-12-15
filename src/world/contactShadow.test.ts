import { describe, expect, it } from 'vitest';
import { castShadowFrom, createContactShadow } from './contactShadow';

/** Straight up, which is what "no estimate" also looks like. */
const OVERHEAD = { x: 0, y: 1, z: 0 };

describe('where the room light throws a shadow', () => {
  it('puts it directly underneath when the light is overhead', () => {
    const shadow = createContactShadow();

    castShadowFrom(shadow, OVERHEAD, 0.3);

    expect(shadow.position.x).toBeCloseTo(0, 5);
    expect(shadow.position.z).toBeCloseTo(0, 5);
  });

  it('throws it away from the light', () => {
    const shadow = createContactShadow();

    // A light up and to the right casts a shadow down and to the left. The
    // direction points *towards* the light, as the spec reports it.
    castShadowFrom(shadow, { x: 0.7, y: 0.7, z: 0 }, 0.3);

    expect(shadow.position.x).toBeLessThan(0);
    expect(shadow.position.z).toBeCloseTo(0, 5);
  });

  it('throws it further for something floating higher', () => {
    const low = createContactShadow();
    const high = createContactShadow();
    const light = { x: 0.6, y: 0.8, z: 0 };

    castShadowFrom(low, light, 0.1);
    castShadowFrom(high, light, 0.3);

    // The genie hovers and the letter stands; their shadows cannot be in the
    // same place, and the gap between them is most of what says one is in the
    // air and the other is not.
    expect(Math.abs(high.position.x)).toBeGreaterThan(Math.abs(low.position.x));
  });

  it('refuses to slide a shadow across the room', () => {
    const shadow = createContactShadow();

    // A light low on the horizon. True, and useless: the scene is left with a
    // dark smear beside it and nothing underneath, which the eye reads as the
    // object floating — the opposite of what a contact shadow is for.
    castShadowFrom(shadow, { x: 0.99, y: 0.02, z: 0 }, 0.4);

    expect(Math.abs(shadow.position.x)).toBeLessThanOrEqual(0.6);
  });

  it('stays on the ground however the light moves', () => {
    const shadow = createContactShadow();
    const before = shadow.position.y;

    castShadowFrom(shadow, { x: 0.5, y: 0.5, z: 0.5 }, 0.3);

    // Lifted a fraction off the floor so it never fights the floor plane for
    // depth — and the light must not change that.
    expect(shadow.position.y).toBe(before);
  });
});
