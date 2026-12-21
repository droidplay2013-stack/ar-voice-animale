import { describe, expect, it } from 'vitest';
import { DogMotion } from './DogMotion';

/** Frames at 60 Hz, for `seconds` of them. */
function run(
  motion: DogMotion,
  seconds: number,
  onFrame?: (reading: ReturnType<DogMotion['update']>) => void,
): void {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) {
    // Deliberately two statements. `onFrame?.(motion.update(dt))` short-circuits
    // the *entire* call expression when there is no callback — arguments
    // included — so the motion would never be advanced by any test that only
    // looks at the end state.
    const reading = motion.update(1 / 60);
    onFrame?.(reading);
  }
}

const near = (value: number, wanted: number, tolerance = 0.02): boolean =>
  Math.abs(value - wanted) <= tolerance;

describe('DogMotion', () => {
  it('arrives, and stops short of the child rather than inside them', () => {
    const motion = new DogMotion();
    // The child is one metre straight ahead of where the dog was put down.
    motion.travelTo({ x: 0, z: 1, speed: 0.6, stopDistance: 0.4 });

    let finishes = 0;
    run(motion, 5, (reading) => {
      if (reading.finished) finishes += 1;
    });

    const { x, z, busy } = motion.reading;
    expect(busy).toBe(false);
    // 1 m away, stopping 0.4 m short: it ends 0.6 m along.
    expect(near(z, 0.6)).toBe(true);
    expect(near(x, 0)).toBe(true);
    // Exactly once, on the frame it got there — whoever barks on arrival must
    // bark once, not sixty times a second for the rest of the session.
    expect(finishes).toBe(1);
  });

  it('turns before it travels, instead of sliding sideways', () => {
    const motion = new DogMotion();
    // Directly behind: a half turn before a single step is taken.
    motion.travelTo({ x: 0, z: -1, speed: 0.6, stopDistance: 0.2 });

    const first = motion.update(1 / 60);
    expect(first.yaw).not.toBe(0);
    // Not a millimetre until it is facing roughly the right way.
    expect(Math.hypot(first.x, first.z)).toBe(0);

    run(motion, 5);
    expect(near(motion.reading.z, -0.8)).toBe(true);
  });

  it('does not bound while it is turning on the spot', () => {
    const motion = new DogMotion();
    // Behind it: several frames of pure turning before the first step.
    motion.travelTo({ x: 0, z: -1, speed: 0.6, stopDistance: 0.2 });

    // The bound is keyed to distance covered, not to time, so a dog that has
    // not moved yet is not bouncing. Keyed to time it hovers while it turns,
    // which reads as a hovering toy rather than an animal.
    for (let frame = 0; frame < 5; frame++) {
      const reading = motion.update(1 / 60);
      expect(Math.hypot(reading.x, reading.z)).toBe(0);
      expect(reading.lift).toBe(0);
    }
  });

  it('faces the way it is going when it gets there', () => {
    const motion = new DogMotion();
    motion.travelTo({ x: 1, z: 0, speed: 0.6, stopDistance: 0.2 });
    run(motion, 5);
    // +X is a quarter turn clockwise from the +Z a prepared model faces.
    expect(near(motion.reading.yaw, Math.PI / 2, 0.05)).toBe(true);
  });

  it('stays within reach of where it was put down', () => {
    const motion = new DogMotion();
    // A child across the room. The dog comes as far as it may and no further:
    // the table it is standing on is about half a metre wide.
    motion.travelTo({ x: 0, z: 9, speed: 1.4, stopDistance: 0 });
    run(motion, 20);

    const distance = Math.hypot(motion.reading.x, motion.reading.z);
    expect(distance).toBeLessThanOrEqual(1.5 + 1e-6);
    expect(near(distance, 1.5, 0.01)).toBe(true);
  });

  it('never sinks through the floor, and lands on it', () => {
    const motion = new DogMotion();
    motion.travelTo({ x: 0.8, z: 0.8, speed: 0.6, stopDistance: 0.1 });

    let lowest = Infinity;
    let highest = -Infinity;
    const phases: number[] = [];
    run(motion, 6, (reading) => {
      lowest = Math.min(lowest, reading.lift);
      highest = Math.max(highest, reading.lift);
      phases.push(reading.stridePhase);
    });

    expect(lowest).toBeGreaterThanOrEqual(0);
    // The body barely moves now: a centimetre between footfalls. Three and a
    // half was the toy-being-bounced look, reported as «المشي … بعيد عن
    // الواقعية». What carries the walk is the gait phase.
    expect(highest).toBeGreaterThan(0.004);
    expect(highest).toBeLessThan(0.02);
    // And the legs really did go round, more than once.
    expect(Math.max(...phases)).toBeGreaterThan(0.9);
    expect(new Set(phases.map((p) => Math.floor(p * 4))).size).toBe(4);
    // Standing on the floor at the end, not frozen mid-air.
    expect(motion.reading.lift).toBe(0);
  });

  it('does not bob or step while standing still', () => {
    const motion = new DogMotion();
    let moved = false;
    run(motion, 3, (reading) => {
      if (reading.lift !== 0 || reading.x !== 0 || reading.z !== 0) moved = true;
      if (reading.gaitIntensity !== 0) moved = true;
    });
    expect(moved).toBe(false);
    expect(motion.reading.busy).toBe(false);
  });

  it('gathers itself before a jump and absorbs the landing', () => {
    // **«وكذلك القفز».** A bare sine arc rose out of a standing pose and
    // landed back in it — an object being lifted, not an animal pushing off.
    const motion = new DogMotion();
    motion.hop(1);

    let crouchBeforeFlight = 0;
    let highest = 0;
    let tuckAloft = 0;
    let crouchAfterFlight = 0;
    let seenAirborne = false;

    run(motion, 2, (reading) => {
      if (reading.lift > 0) {
        seenAirborne = true;
        highest = Math.max(highest, reading.lift);
        tuckAloft = Math.max(tuckAloft, reading.tuck);
      } else if (seenAirborne) {
        crouchAfterFlight = Math.max(crouchAfterFlight, reading.crouch);
      } else {
        crouchBeforeFlight = Math.max(crouchBeforeFlight, reading.crouch);
      }
    });

    // It bent its legs before it left the ground …
    expect(crouchBeforeFlight).toBeGreaterThan(0.8);
    // … drew them up while it was off it …
    expect(tuckAloft).toBeGreaterThan(0.8);
    // … and took the landing on them instead of arriving rigid.
    expect(crouchAfterFlight).toBeGreaterThan(0.8);
    expect(highest).toBeGreaterThan(0.1);
    // Flat on the floor and unbent when it is over.
    expect(motion.reading.lift).toBe(0);
    expect(motion.reading.crouch).toBe(0);
    expect(motion.reading.tuck).toBe(0);
  });

  it('walks its feet round a spin instead of turning on frozen legs', () => {
    const motion = new DogMotion();
    motion.spin(1);
    const phases: number[] = [];
    run(motion, 2, (reading) => phases.push(reading.stridePhase));
    expect(new Set(phases.map((p) => Math.floor(p * 4))).size).toBeGreaterThan(1);
  });

  it('stops where it stands when told to', () => {
    const motion = new DogMotion();
    motion.travelTo({ x: 0, z: 1.2, speed: 0.6, stopDistance: 0 });
    run(motion, 0.5);
    const halfway = motion.reading.z;
    expect(halfway).toBeGreaterThan(0);

    motion.halt();
    run(motion, 2);
    expect(motion.reading.z).toBe(halfway);
    expect(motion.reading.busy).toBe(false);
    // Whatever height it was caught at, it comes down.
    expect(motion.reading.lift).toBe(0);
  });

  it('jumps the number of times it was asked and comes down', () => {
    const motion = new DogMotion();
    motion.hop(2);

    let highest = 0;
    let airborneFrames = 0;
    run(motion, 3, (reading) => {
      highest = Math.max(highest, reading.lift);
      if (reading.lift > 0) airborneFrames += 1;
    });

    expect(highest).toBeGreaterThan(0.1);
    // Two hops of 0.45 s each, so about 54 frames in the air at 60 Hz.
    expect(airborneFrames).toBeGreaterThan(40);
    expect(airborneFrames).toBeLessThan(60);
    expect(motion.reading.lift).toBe(0);
    expect(motion.reading.busy).toBe(false);
  });

  it('comes back round to where it was looking after a spin', () => {
    const motion = new DogMotion();
    motion.spin(1);
    run(motion, 4);

    expect(motion.reading.busy).toBe(false);
    expect(near(motion.reading.yaw, Math.PI * 2, 0.01)).toBe(true);
    expect(motion.reading.lift).toBe(0);
  });

  it('gives up a journey when a new order arrives', () => {
    const motion = new DogMotion();
    motion.travelTo({ x: 0, z: 1.2, speed: 0.6, stopDistance: 0 });
    run(motion, 0.5);
    motion.hop(1);
    run(motion, 1);
    // It hopped where it stood: the journey was abandoned, not queued behind it.
    expect(motion.reading.z).toBeLessThan(1.2);
    expect(motion.reading.busy).toBe(false);
  });

  it('follows a child who keeps walking without restarting the bound', () => {
    const motion = new DogMotion();
    motion.travelTo({ x: 0, z: 1.2, speed: 0.6, stopDistance: 0.3 });
    run(motion, 0.6);
    const bounding = motion.reading.lift;
    expect(bounding).toBeGreaterThan(0);

    // The child takes a step sideways. The dog turns to the new spot and keeps
    // bounding; it does not land flat because its journey started over.
    motion.retarget({ x: 0.5, z: 1.2, speed: 0.6, stopDistance: 0.3 });
    const next = motion.update(1 / 60);
    expect(next.busy).toBe(true);
    expect(next.lift).toBeGreaterThan(0);

    run(motion, 5);
    const { x, z } = motion.reading;
    expect(Math.hypot(0.5 - x, 1.2 - z)).toBeLessThanOrEqual(0.31);
  });

  it('starts a journey when retargeted while standing still', () => {
    const motion = new DogMotion();
    motion.retarget({ x: 0, z: 1, speed: 0.6, stopDistance: 0.2 });
    expect(motion.reading.busy).toBe(true);
    run(motion, 5);
    expect(motion.reading.z).toBeGreaterThan(0.7);
  });

  /**
   * The journey used to run at one flat speed: full pace on the first frame and
   * a dead stop on the last. Both ends were visible on a phone — the stop worst
   * of all, because arriving went from 0.6 m/s to nothing inside one frame.
   */
  describe('leans into a journey and out of it', () => {
    /** Distance covered on each frame of a straight-ahead walk. */
    const steps = (): number[] => {
      const motion = new DogMotion();
      motion.travelTo({ x: 0, z: 1, speed: 0.6, stopDistance: 0.2 });
      const out: number[] = [];
      let last = 0;
      run(motion, 4, (reading) => {
        const travelled = Math.hypot(reading.x, reading.z);
        out.push(travelled - last);
        last = travelled;
      });
      return out.filter((step) => step > 0);
    };

    it('sets off gradually rather than at full pace', () => {
      const moving = steps();
      const full = 0.6 / 60;
      // The first stride is a fraction of full pace, and the dog is at full
      // pace soon after — a third of a second, which is one bound.
      expect(moving[0] as number).toBeLessThan(full * 0.35);
      expect(moving[20] as number).toBeGreaterThan(full * 0.9);
    });

    it('slows down before it arrives rather than stopping dead', () => {
      const moving = steps();
      const last = moving[moving.length - 1] as number;
      const middle = moving[Math.floor(moving.length / 2)] as number;
      expect(last).toBeLessThan(middle * 0.5);
    });

    it('still gets there, and still reports arriving exactly once', () => {
      const motion = new DogMotion();
      motion.travelTo({ x: 0, z: 1, speed: 0.6, stopDistance: 0.2 });
      let finishes = 0;
      run(motion, 6, (reading) => {
        if (reading.finished) finishes += 1;
      });
      expect(finishes).toBe(1);
      expect(near(motion.reading.z, 0.8)).toBe(true);
    });

    it('starts the next journey from a standstill too', () => {
      const motion = new DogMotion();
      motion.travelTo({ x: 0, z: 0.6, speed: 0.6, stopDistance: 0.2 });
      run(motion, 4);
      // Second trip, straight on: a pace left over from the first would show
      // up as a full-speed first frame.
      motion.travelTo({ x: 0, z: 1.2, speed: 0.6, stopDistance: 0.2 });
      const before = motion.reading.z;
      const first = motion.update(1 / 60);
      expect(first.z - before).toBeLessThan(0.6 / 60 * 0.35);
    });
  });
});
