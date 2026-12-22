import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DogMotion } from '@/animals/DogMotion';

const SOURCE = readFileSync('src/app/Game.ts', 'utf8');

/**
 * The generated walk has to be able to let go of the legs.
 *
 * Both halves of «تعال وارقص تجعل ارجله jitters واحيانا تختفي الرجل الامامية»
 * came out of one early return: the motion was only ticked while it had
 * somewhere to be, so the fade that hands the legs back never ran.
 */
describe('the generated walk fades out of the legs', () => {
  it('ticks the motion whether or not the dog has anywhere to be', () => {
    const loop = SOURCE.slice(SOURCE.indexOf('private updateAnimalMotion('));
    const body = loop.slice(0, loop.indexOf('\n  }'));

    const ticked = body.indexOf('motion.update(delta)');
    const skipped = body.indexOf('if (!motion.busy && !this.following) return;');
    expect(ticked, 'the motion is never ticked').toBeGreaterThan(0);
    expect(skipped, 'the early return is gone').toBeGreaterThan(0);
    expect(ticked, 'the tick is still behind the early return').toBeLessThan(skipped);
  });

  it('hands the legs over on the same frames it ticks', () => {
    // A reading taken and not passed on is a fade nothing acts upon.
    const loop = SOURCE.slice(SOURCE.indexOf('private updateAnimalMotion('));
    const body = loop.slice(0, loop.indexOf('\n  }'));

    const driven = body.indexOf('this.gait?.drive(reading)');
    const skipped = body.indexOf('if (!motion.busy && !this.following) return;');
    expect(driven).toBeGreaterThan(0);
    expect(driven).toBeLessThan(skipped);
  });

  it('lets a standing dog actually reach zero', () => {
    // The arithmetic the above exists to run. A dog that has just spun is at
    // full authority over its own legs; a second later it must have none, or
    // the next clip is fighting a walk that is no longer happening.
    const motion = new DogMotion();
    motion.spin(1);
    // Up to the instant the spin ends, and no further: the fade starts on the
    // very next frame, so a fixed number of frames would measure the fade
    // rather than what it is fading from.
    let frames = 0;
    while (motion.busy && frames < 600) {
      motion.update(1 / 60);
      frames += 1;
    }
    expect(frames, 'the spin never finished').toBeLessThan(600);
    expect(motion.reading.gaitIntensity, 'the spin drove no legs').toBeGreaterThan(0);

    // Exactly what the early return used to skip.
    for (let t = 0; t < 1; t += 1 / 60) motion.update(1 / 60);
    expect(motion.reading.gaitIntensity).toBe(0);
    expect(motion.reading.crouch).toBe(0);
    expect(motion.reading.tuck).toBe(0);
  });

  it('lets a journey stop holding the legs mid-stride', () => {
    // A journey decelerates into its stop, so the authority it freezes at is a
    // residue rather than the whole — measured below, about five per cent. The
    // spin above is the one that stops at full tilt. Both are permanent without
    // the tick, and a permanent five per cent pull on four legs is a tremor
    // under every clip that follows.
    //
    // A hop is not in this list: it clears its own tuck on the way down, so it
    // never stuck, and a test built on it would have passed with the fade
    // deleted. It did.
    const motion = new DogMotion();
    motion.travelTo({ x: 0, z: 0.8, speed: 0.6, stopDistance: 0 });

    let frames = 0;
    let peak = 0;
    while (motion.busy && frames < 1200) {
      motion.update(1 / 60);
      peak = Math.max(peak, motion.reading.gaitIntensity);
      frames += 1;
    }
    expect(frames, 'the journey never ended').toBeLessThan(1200);
    expect(peak, 'it walked without moving its legs').toBeGreaterThan(0.9);
    expect(motion.reading.gaitIntensity, 'nothing was left to fade').toBeGreaterThan(0);

    // Arrived, and still being ticked — which is the whole of the fix.
    for (let t = 0; t < 1; t += 1 / 60) motion.update(1 / 60);
    expect(motion.reading.gaitIntensity, 'the stride is still being held').toBe(0);
  });

});

describe('a dog that is off its feet', () => {
  it('is reported to the fidget clock as settled', () => {
    const live = SOURCE.slice(SOURCE.indexOf('private updateAnimalLiveliness('));
    const body = live.slice(0, live.indexOf('\n  }'));

    // The same two poses `setOff` stands it up out of — one list, not two
    // opinions about which poses end with a dog on the floor.
    expect(body).toMatch(/settled:[^,]*POSES_OFF_ITS_FEET\.has\(held\)/);
  });
});
