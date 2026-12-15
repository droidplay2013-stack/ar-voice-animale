import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, ResolutionGovernor } from './ResolutionGovernor';

const WINDOW = 0.5;

/** Feeds `seconds` worth of samples at one frame rate, counting the changes. */
function hold(governor: ResolutionGovernor, fps: number, seconds: number): number {
  let changes = 0;
  for (let elapsed = 0; elapsed < seconds; elapsed += WINDOW) {
    if (governor.sample(fps, WINDOW)) changes += 1;
  }
  return changes;
}

describe('ResolutionGovernor', () => {
  it('starts at whatever the device asks for, up to the cap', () => {
    expect(new ResolutionGovernor(3).pixelRatio).toBe(DEFAULT_LIMITS.max);
    // A device that wants less than the cap is not pushed up to it: drawing
    // more pixels than the screen has is pure waste.
    expect(new ResolutionGovernor(1).pixelRatio).toBe(1);
  });

  it('sheds pixels when the phone cannot keep up', () => {
    const governor = new ResolutionGovernor(3);
    const before = governor.pixelRatio;

    hold(governor, 25, 10);

    expect(governor.pixelRatio).toBeLessThan(before);
  });

  it('stops shedding at the floor rather than down to nothing', () => {
    const governor = new ResolutionGovernor(3);

    // A minute of a frame rate no amount of resolution will fix — a device
    // that simply cannot run the scene. It must not end up drawing one pixel.
    hold(governor, 5, 60);

    expect(governor.pixelRatio).toBe(DEFAULT_LIMITS.min);
  });

  it('leaves a comfortable phone alone', () => {
    const governor = new ResolutionGovernor(3);

    const changes = hold(governor, 60, 30);

    // Already at the cap and running well. Every change here would be a
    // reallocated drawing buffer bought for nothing.
    expect(changes).toBe(0);
    expect(governor.pixelRatio).toBe(DEFAULT_LIMITS.max);
  });

  it('climbs back once the hard part is over', () => {
    const governor = new ResolutionGovernor(3);
    hold(governor, 25, 10);
    const dropped = governor.pixelRatio;

    hold(governor, 60, 20);

    expect(governor.pixelRatio).toBeGreaterThan(dropped);
    expect(governor.pixelRatio).toBe(DEFAULT_LIMITS.max);
  });

  it('does not climb on the one good sample a drop always produces', () => {
    const governor = new ResolutionGovernor(3);
    hold(governor, 25, 10);
    const dropped = governor.pixelRatio;

    // Time passed on a middling frame rate, so that the settle period is spent
    // and it is the patience — not the clock — refusing what comes next.
    const middling = (DEFAULT_LIMITS.floorFps + DEFAULT_LIMITS.comfortableFps) / 2;
    hold(governor, middling, DEFAULT_LIMITS.settleSeconds * 2);

    for (let i = 0; i < DEFAULT_LIMITS.patience - 1; i++) governor.sample(60, WINDOW);

    // Believing the first good half-second undoes the drop immediately, and
    // the next bad sample redoes it: the image pulses for as long as the scene
    // sits near the boundary.
    expect(governor.pixelRatio).toBe(dropped);

    // The very next one is the run it was waiting for.
    expect(governor.sample(60, WINDOW)).toBe(true);
    expect(governor.pixelRatio).toBeGreaterThan(dropped);
  });

  it('holds steady on a frame rate between the two thresholds', () => {
    const governor = new ResolutionGovernor(3);
    const between = (DEFAULT_LIMITS.floorFps + DEFAULT_LIMITS.comfortableFps) / 2;

    const changes = hold(governor, between, 60);

    // The gap between "shed" and "climb" is what stops the hunt. With one
    // threshold instead of two, this is the frame rate that oscillates for ever.
    expect(changes).toBe(0);
  });

  it('moves one step at a time however bad it gets', () => {
    const governor = new ResolutionGovernor(3);
    const before = governor.pixelRatio;

    // One catastrophic reading must not collapse the image — a stall while a
    // texture uploads reads exactly like this, and is over by the next frame.
    expect(governor.sample(1, WINDOW)).toBe(true);
    expect(before - governor.pixelRatio).toBeCloseTo(0.25, 5);

    // …and nothing more until the decision has had time to take effect.
    const stepped = governor.pixelRatio;
    hold(governor, 1, DEFAULT_LIMITS.settleSeconds - WINDOW);
    expect(governor.pixelRatio).toBe(stepped);
  });
});
