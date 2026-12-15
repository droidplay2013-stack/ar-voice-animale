import { describe, expect, it } from 'vitest';
import { Vector3, type Points } from 'three';
import { LetterDust } from './LetterDust';

/**
 * Lowest grain the field is heading for, in its own space.
 *
 * Reads `aTo` — where the grains end up — rather than `position`, which is
 * where a morph started from. Reading the start makes the test pass whatever
 * the code does, which is worse than having no test at all.
 */
function lowestGrain(dust: LetterDust): number {
  const targets = (dust.object3D as Points).geometry.getAttribute('aTo');
  let lowest = Infinity;
  for (let i = 0; i < targets.count; i++) lowest = Math.min(lowest, targets.getY(i));
  return lowest;
}

describe('the surface the dust rests on', () => {
  it('keeps the resting nebula out of the table it sits on', () => {
    // Deliberately a cloud that *would* sink: 60 cm across and centred only a
    // hand's width above the desk, which is what the calibration panel produces
    // the moment anyone widens the nebula. Half a cloud swallowed by the
    // furniture is the fastest way to break the illusion that any of this is
    // really there.
    const dust = new LetterDust({ count: 800, idleRadius: 0.3, center: new Vector3(0, 0.1, 0) });

    expect(lowestGrain(dust)).toBeGreaterThan(0);
    dust.dispose();
  });

  it('holds every shape above the surface, not just the first one', () => {
    const dust = new LetterDust({ count: 800, idleRadius: 0.3, center: new Vector3(0, 0.1, 0) });

    dust.idle(0.1);

    expect(lowestGrain(dust)).toBeGreaterThan(0);
    dust.dispose();
  });

  it('follows the surface when told it has moved', () => {
    const dust = new LetterDust({ count: 800, idleRadius: 0.3, center: new Vector3(0, 0.5, 0) });

    dust.setSurfaceHeight(0.45);
    dust.idle(0.1);

    // The floor is a property of the room, not of the cloud: placing the studio
    // on a desk rather than a floor moves it.
    expect(lowestGrain(dust)).toBeGreaterThanOrEqual(0.45);
    dust.dispose();
  });
});

describe('the dust circling a shape', () => {
  it('turns the whole cloud rather than standing still', () => {
    const dust = new LetterDust({ idleRadius: 0.15 });

    dust.orbit(0.17);
    for (let i = 0; i < 60; i++) dust.update(1 / 60);
    const turned = dust.object3D.rotation.y;

    // The travel is what makes it read as attending to the shape rather than
    // carrying on with its own business beside it.
    expect(turned).toBeGreaterThan(0.3);
    dust.dispose();
  });

  it('turns about the shape, not about the table', () => {
    const dust = new LetterDust({ idleRadius: 0.15 });
    dust.setCenter(new Vector3(0.2, 0.13, 0));

    dust.orbit(0.17);
    dust.update(1 / 60);
    const field = dust.object3D;

    // An Object3D only ever turns about its own origin, so the ring is sampled
    // at zero and the object is moved to the centre. Get this wrong and the
    // ring swings sideways — a wobble, not an orbit.
    expect(field.position.x).toBeCloseTo(0.2, 5);
    expect(field.position.y).toBeCloseTo(0.13, 5);
    dust.dispose();
  });

  it('puts the cloud back when it stops circling', () => {
    const dust = new LetterDust({ idleRadius: 0.15 });
    dust.setCenter(new Vector3(0.2, 0.13, 0));
    dust.orbit(0.17);
    for (let i = 0; i < 60; i++) dust.update(1 / 60);

    dust.idle(0.5);
    dust.update(1 / 60);
    const field = dust.object3D;

    // Every other shape bakes the centre into its own points, so a leftover
    // offset would move the next letter off the table by exactly that much.
    expect(field.position.x).toBe(0);
    expect(field.rotation.y).toBe(0);
    dust.dispose();
  });
});


describe('the shake that says no', () => {
  it('moves the cloud aside and brings it back', () => {
    const dust = new LetterDust();

    dust.shake(0.4);
    let furthest = 0;
    for (let i = 0; i < 24; i++) {
      dust.update(1 / 60);
      furthest = Math.max(furthest, Math.abs(dust.object3D.position.x));
    }

    // A spoken «لا» is not enough at this age: the child is looking at the
    // letter, not reading the bubble, and half of them cannot read it anyway.
    expect(furthest).toBeGreaterThan(0.005);

    for (let i = 0; i < 40; i++) dust.update(1 / 60);
    // And it has to stop. A cloud left leaning is a cloud nobody re-centred.
    expect(dust.object3D.position.x).toBe(0);
    dust.dispose();
  });

  it('settles rather than wobbling at full width to the end', () => {
    const dust = new LetterDust();
    dust.shake(0.6);

    let early = 0;
    for (let i = 0; i < 10; i++) {
      dust.update(1 / 60);
      early = Math.max(early, Math.abs(dust.object3D.position.x));
    }
    let late = 0;
    for (let i = 0; i < 10; i++) {
      dust.update(1 / 60);
      late = Math.max(late, Math.abs(dust.object3D.position.x));
    }

    // A shudder that dies away reads as an answer; one that keeps its
    // amplitude to the last frame reads as something that broke.
    expect(late).toBeLessThan(early);
    dust.dispose();
  });
});
