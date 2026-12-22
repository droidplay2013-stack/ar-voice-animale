import { describe, expect, it } from 'vitest';
import { ALIVE_GAP_MAX, ALIVE_GAP_MIN, AliveClock, type AliveWorld } from './AliveClock';

const FREE: AliveWorld = { talking: false, moving: false, canBark: true, settled: false };
/** Mid-range, so a wait is the same every time and the tests are not a gamble. */
const steady = () => 0.5;
const GAP = ALIVE_GAP_MIN + 0.5 * (ALIVE_GAP_MAX - ALIVE_GAP_MIN);

/** Runs the clock in frame-sized steps until it acts, or gives up. */
function runUntilAction(clock: AliveClock, world: AliveWorld, seconds = 40): string {
  for (let t = 0; t < seconds; t += 1 / 60) {
    const action = clock.tick(1 / 60, world);
    if (action !== 'nothing') return action;
  }
  return 'nothing';
}

describe('AliveClock', () => {
  it('waits, then acts', () => {
    const clock = new AliveClock(steady);

    // Nothing at all for the first stretch: a dog that reacts the instant the
    // genie stops talking is answering, not living.
    expect(clock.tick(GAP - 0.5, FREE)).toBe('nothing');
    expect(clock.tick(1, FREE)).not.toBe('nothing');
  });

  it('never barks twice running', () => {
    const clock = new AliveClock(steady);
    const acts = [
      runUntilAction(clock, FREE),
      runUntilAction(clock, FREE),
      runUntilAction(clock, FREE),
      runUntilAction(clock, FREE),
    ];

    // Two barks in a row sound like a loop playing; a bark and then a bounce
    // reads as a dog amusing itself.
    for (let i = 1; i < acts.length; i++) {
      expect([acts[i - 1], acts[i]]).not.toEqual(['bark', 'bark']);
    }
    expect(acts).toContain('bark');
    expect(acts).toContain('hop');
  });

  it('holds off while the genie is talking', () => {
    const clock = new AliveClock(steady);

    // The dog interrupting the instructions is worse than the dog standing
    // still — and the lesson is three spoken prompts long.
    expect(runUntilAction(clock, { ...FREE, talking: true })).toBe('nothing');
  });

  it('holds off while the dog is already moving', () => {
    const clock = new AliveClock(steady);

    // A hop on top of a walk fights the walk, and the dog comes when it is
    // called — which is the one command worth the whole mode.
    expect(runUntilAction(clock, { ...FREE, moving: true })).toBe('nothing');
  });

  it('starts the wait over rather than resuming it', () => {
    const clock = new AliveClock(steady);

    clock.tick(GAP - 0.2, FREE);
    // One frame of talking in the last fifth of a second before he would act.
    clock.tick(1 / 60, { ...FREE, talking: true });

    // If the clock resumed, he would bark a fifth of a second after the line
    // ended, which is exactly the timing that reads as talking back.
    expect(clock.tick(0.3, FREE)).toBe('nothing');
    expect(clock.waitingFor).toBeGreaterThan(GAP - 1);
  });

  it('hops every time when the animal has no bark sounds', () => {
    const clock = new AliveClock(steady);
    const mute = { ...FREE, canBark: false, settled: false };

    // A second animal with no sounds must not stand still every other turn.
    expect(runUntilAction(clock, mute)).toBe('hop');
    expect(runUntilAction(clock, mute)).toBe('hop');
  });

  it('does not wait the same length twice', () => {
    const clock = new AliveClock();
    const waits = new Set<number>();

    for (let i = 0; i < 6; i++) {
      runUntilAction(clock, FREE);
      waits.add(clock.waitingFor);
    }

    // A fixed interval is the one thing that tells a child a machine is behind
    // it: an animal that barks every eight seconds exactly is a metronome.
    expect(waits.size).toBeGreaterThan(1);
    for (const wait of waits) {
      expect(wait).toBeGreaterThanOrEqual(ALIVE_GAP_MIN);
      expect(wait).toBeLessThanOrEqual(ALIVE_GAP_MAX);
    }
  });
  it('does not get a dog off the floor to bounce', () => {
    // «عندما ينام يقفز تلقائيا لا نريد». A child who tells a dog to lie down and
    // then watches it bounce off the floor has been shown that the word did
    // not take.
    const settled: AliveWorld = { ...FREE, settled: true };
    const clock = new AliveClock(steady);

    // Eight turns is long enough that the bark/hop alternation would have
    // offered a hop four times over.
    for (let turn = 0; turn < 8; turn += 1) {
      expect(runUntilAction(clock, settled)).toBe('bark');
    }
  });

  it('settles for silence rather than a bounce when the animal has no voice', () => {
    // Not the dog — it barks — but an animal added later without sounds must
    // not fall back to the one thing a lying animal cannot do.
    const mute: AliveWorld = { ...FREE, canBark: false, settled: true };
    const clock = new AliveClock(steady);

    expect(runUntilAction(clock, mute)).toBe('nothing');
  });

  it('still bounces when the dog is on its feet', () => {
    // The guard above must not have turned the fidget off altogether.
    const clock = new AliveClock(steady);
    const seen = new Set<string>();

    for (let turn = 0; turn < 6; turn += 1) seen.add(runUntilAction(clock, FREE));
    expect(seen).toContain('hop');
    expect(seen).toContain('bark');
  });
});
