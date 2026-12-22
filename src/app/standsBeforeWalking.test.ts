import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Read as source, for the same reason as `standingFactsAreRemembered`: `Game`
 * needs a renderer, an XR session and a loaded model to exist at all, so the
 * wiring is asserted where it is written.
 */
const GAME = readFileSync(join(process.cwd(), 'src/app/Game.ts'), 'utf8');

describe('a dog that is lying down stands up before it walks', () => {
  it('sends every journey through the one place that checks', () => {
    // **«اذا كان نائما او جالسا فليقف قبل ان يمشي».** A dog told «تعال» while
    // it was lying down set off lying down: a sitting pose sliding across a
    // table, which is exactly the thing the generated walk exists to stop.
    const body = GAME.slice(GAME.indexOf('private travelToChild'), GAME.indexOf('private startFetch'));
    expect(body).toContain('this.setOff(');
    expect(body, 'this journey skips the posture check').not.toMatch(/this\.motion\.travelTo\(/);

    const fetch = GAME.slice(GAME.indexOf('private startFetch'), GAME.indexOf('private arrive'));
    expect(fetch).toContain('this.setOff(');
    expect(fetch, 'fetching skips the posture check').not.toMatch(/this\.motion\.travelTo\(/);
  });

  it('plays the pose its own exit, rather than cutting to standing', () => {
    // The animator already knows how: forward through the clip's animated exit
    // where there is one, rewinding it where there is not. Cutting straight to
    // Idle is the snap this replaced.
    const setOff = GAME.slice(GAME.indexOf('private setOff'), GAME.indexOf('private speedOf'));
    expect(setOff).toMatch(/isLoopingClip\(/);
    expect(setOff).toContain('animator.play(AnimalClip.Idle)');
    expect(setOff).toContain('this.standingUpFor = destination');
  });

  it('waits only for the two poses that are actually off its feet', () => {
    // **«حركة تعال … لا تستجيب بعد استخدام حركات اخرى».** The only way out of a
    // held pose is to play it backwards at the speed it was animated, so
    // waiting for *every* pose meant a dog asked to come after a roll-over
    // spent 8.4 seconds undoing the roll before it moved.
    const table = GAME.slice(GAME.indexOf('const POSES_OFF_ITS_FEET'));
    const body = table.slice(0, table.indexOf(']'));
    expect(body).toContain('AnimalClip.Sit');
    expect(body).toContain('AnimalClip.LieDown');
    // Both of these end with the dog standing; neither is anything to get up
    // from, and rewinding them is 4.2 and 8.4 seconds of answering nothing.
    expect(body, 'shaking a paw is done from standing').not.toContain('ShakePaw');
    expect(body, 'the roll-over window ends back on all four').not.toContain('RollOver');

    const setOff = GAME.slice(GAME.indexOf('private setOff'), GAME.indexOf('private speedOf'));
    expect(setOff).toContain('POSES_OFF_ITS_FEET.has(held)');
    // And a trick that ends standing goes back to resting without unwinding.
    expect(setOff).toMatch(/play\(AnimalClip\.Idle, \{ skipExit: true \}\)/);
  });

  it('holds the journey until it is actually upright', () => {
    const tick = GAME.slice(GAME.indexOf('private updateAnimalMotion'));
    const held = tick.slice(0, tick.indexOf('if (this.following)'));
    expect(held).toContain('const waiting = this.standingUpFor;');
    expect(held).toMatch(/transitioning === false/);
    expect(held).toContain('motion.travelTo(waiting)');
    expect(held).toContain('this.standingUpFor = undefined;');
  });

  it('drops the held journey when the dog is told to do something else', () => {
    // A dog told to sit while it is getting up to walk sits down.
    const command = GAME.slice(GAME.indexOf('const clip = CLIP_FOR_COMMAND[action]'));
    expect(command.slice(0, command.indexOf('return true;'))).toContain(
      'this.standingUpFor = undefined',
    );
  });
});
