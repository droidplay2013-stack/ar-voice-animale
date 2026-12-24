import { describe, expect, it } from 'vitest';
import { AnimationClip, Object3D, VectorKeyframeTrack } from 'three';
import { AnimalAnimator } from './AnimalAnimator';
import { AnimalClip } from './Animal';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';

/** A 12-second timeline, mimicking a Sketchfab export with several actions in one clip. */
function createTimeline(name: string): AnimationClip {
  const times = Array.from({ length: 13 }, (_, i) => i);
  const values = times.flatMap((t) => [0, t, 0]);
  return new AnimationClip(name, 12, [new VectorKeyframeTrack('.position', times, values)]);
}

/**
 * A clip where one track is keyed only at t=0 — exactly the shape that makes
 * `AnimationUtils.subclip` drop bones and splay the skeleton.
 */
function createSparseTimeline(name: string): AnimationClip {
  return new AnimationClip(name, 12, [
    new VectorKeyframeTrack('.position', [0, 6, 12], [0, 0, 0, 0, 1, 0, 0, 2, 0]),
    new VectorKeyframeTrack('.scale', [0], [1, 1, 1]),
  ]);
}

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

describe('AnimalAnimator', () => {
  it('slices a long timeline into the clips the game asks for', () => {
    const root = new Object3D();
    const timeline = createTimeline('Doggo|Action');

    const animator = new AnimalAnimator(
      root,
      [timeline],
      {
        [AnimalClip.Idle]: { clip: 'Doggo|Action', from: 0, to: 5 },
        [AnimalClip.LieDown]: { clip: 'Doggo|Action', from: 6, to: 8 },
      },
      silentLogger(),
    );

    expect(animator.available).toEqual([AnimalClip.Idle, AnimalClip.LieDown]);
    expect(animator.supports(AnimalClip.LieDown)).toBe(true);
    animator.dispose();
  });

  it('accepts models that ship separately named clips', () => {
    const root = new Object3D();

    const animator = new AnimalAnimator(
      root,
      [createTimeline('Walk')],
      { [AnimalClip.Walk]: 'Walk' },
      silentLogger(),
    );

    expect(animator.supports(AnimalClip.Walk)).toBe(true);
    animator.dispose();
  });

  it('matches a clip name that the exporter prefixed with the armature', () => {
    const root = new Object3D();

    const animator = new AnimalAnimator(
      root,
      [createTimeline('AnimalArmature|Walk')],
      { [AnimalClip.Walk]: 'Walk' },
      silentLogger(),
    );

    expect(animator.supports(AnimalClip.Walk)).toBe(true);
    animator.dispose();
  });

  it('reports an unmapped clip as unsupported instead of throwing', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(root, [createTimeline('Idle')], {}, silentLogger());

    expect(animator.supports(AnimalClip.Jump)).toBe(false);
    expect(animator.play(AnimalClip.Jump)).toBe(false);
    animator.dispose();
  });

  it('skips a clip whose source is missing from the model', () => {
    const root = new Object3D();

    const animator = new AnimalAnimator(
      root,
      [createTimeline('Idle')],
      { [AnimalClip.Run]: 'ThisClipDoesNotExist' },
      silentLogger(),
    );

    expect(animator.available).toEqual([]);
    animator.dispose();
  });

  it('keeps the full timeline instead of cutting it, so no bone loses its track', () => {
    const root = new Object3D();
    const timeline = createSparseTimeline('Doggo|Action');

    const animator = new AnimalAnimator(
      root,
      [timeline],
      { [AnimalClip.LieDown]: { clip: 'Doggo|Action', from: 7, to: 9 } },
      silentLogger(),
    );
    animator.play(AnimalClip.LieDown);

    // Playback is windowed, not sliced: the source clip is untouched, so the
    // `.scale` track keyed only at t=0 still drives the model inside 7-9s.
    expect(animator.timelineDuration).toBeCloseTo(12, 5);
    expect(timeline.tracks).toHaveLength(2);
    expect(animator.timelinePosition).toBeCloseTo(7, 5);
    animator.dispose();
  });

  it('restarts at the window start when a looping clip reaches its end', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(
      root,
      [createTimeline('Doggo|Action')],
      { [AnimalClip.Idle]: { clip: 'Doggo|Action', from: 2, to: 4 } },
      silentLogger(),
    );

    animator.play(AnimalClip.Idle, { loop: true });
    animator.update(2.5); // past the window end

    expect(animator.timelinePosition).toBeCloseTo(2, 1);
    animator.dispose();
  });

  it('holds the final pose when a one-shot clip reaches its end', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(
      root,
      [createTimeline('Doggo|Action')],
      { [AnimalClip.LieDown]: { clip: 'Doggo|Action', from: 2, to: 4 } },
      silentLogger(),
    );

    animator.play(AnimalClip.LieDown, { loop: false });
    animator.update(3);
    animator.update(3);

    // Stays parked at the end of the window: the dog remains seated.
    expect(animator.timelinePosition).toBeCloseTo(4, 1);
    animator.dispose();
  });

  it('tells a trick in progress from a pose being held', () => {
    // `playing` names the clip in both cases, and a dog that counted a held
    // pose as «busy» lay down once and never answered a noise again.
    const animator = new AnimalAnimator(
      new Object3D(),
      [createTimeline('Action')],
      { [AnimalClip.LieDown]: { clip: 'Action', from: 6, to: 8 } },
      silentLogger(),
    );
    animator.play(AnimalClip.LieDown, { loop: false });
    animator.update(1);
    expect(animator.holding).toBe(false);
    animator.update(1.5);
    expect(animator.holding).toBe(true);
    expect(animator.playing).toBe(AnimalClip.LieDown);
    animator.dispose();
  });

  describe('leaving a held pose', () => {
    /** Sit holds 2-4s and has an animated stand-up running 4 -> 5s. */
    const clipMap = {
      [AnimalClip.Idle]: { clip: 'Doggo|Action', from: 8, to: 11 },
      [AnimalClip.LieDown]: { clip: 'Doggo|Action', from: 2, to: 4, exitTo: 5 },
      [AnimalClip.RollOver]: { clip: 'Doggo|Action', from: 6, to: 7 },
    };

    function seatedAnimator(): AnimalAnimator {
      const animator = new AnimalAnimator(
        new Object3D(),
        [createTimeline('Doggo|Action')],
        clipMap,
        silentLogger(),
      );
      animator.play(AnimalClip.LieDown, { loop: false });
      animator.update(2.5); // reaches the end of the sit and parks there
      return animator;
    }

    it('plays the animated stand-up before the next clip instead of cutting', () => {
      const animator = seatedAnimator();

      animator.play(AnimalClip.Idle);

      // Still inside the stand-up, not teleported to the idle window.
      expect(animator.transitioning).toBe(true);
      expect(animator.timelinePosition).toBeGreaterThanOrEqual(4);
      expect(animator.timelinePosition).toBeLessThanOrEqual(5);
      animator.dispose();
    });

    it('goes straight there when told to skip the exit', () => {
      // **«تعال … لا تستجيب بعد استخدام حركات اخرى».** The exit is the held
      // pose played backwards at the speed it was animated. For a short pose
      // that is right; for a whole trick it is seconds of undoing it. On the
      // real dog, rewinding the roll-over takes 8.4 of them, and the game
      // looks like it has stopped listening.
      const animator = seatedAnimator();

      animator.play(AnimalClip.Idle, { skipExit: true });

      expect(animator.transitioning, 'it is still unwinding the pose').toBe(false);
      expect(animator.playing).toBe(AnimalClip.Idle);
      expect(animator.timelinePosition).toBeGreaterThanOrEqual(8);
      animator.dispose();
    });

    it('still leaves a pose properly when it is not told to skip', () => {
      // The flag must not become the way out of every pose: a dog that stands
      // up by cutting is the snap the exit exists to avoid.
      const animator = seatedAnimator();
      animator.play(AnimalClip.Idle, { skipExit: false });
      expect(animator.transitioning).toBe(true);
      animator.dispose();
    });

    it('arrives at the requested clip once the transition finishes', () => {
      const animator = seatedAnimator();

      animator.play(AnimalClip.Idle);
      animator.update(1.5); // completes the 4 -> 5s stand-up

      expect(animator.transitioning).toBe(false);
      expect(animator.playing).toBe(AnimalClip.Idle);
      expect(animator.timelinePosition).toBeGreaterThanOrEqual(8);
      animator.dispose();
    });

    it('reports the destination clip immediately, while still transitioning', () => {
      const animator = seatedAnimator();

      animator.play(AnimalClip.RollOver, { loop: false });

      expect(animator.playing).toBe(AnimalClip.RollOver);
      animator.dispose();
    });

    it('rewinds the pose when the model has no animated exit', () => {
      const animator = new AnimalAnimator(
        new Object3D(),
        [createTimeline('Doggo|Action')],
        clipMap,
        silentLogger(),
      );
      animator.play(AnimalClip.RollOver, { loop: false }); // window 6-7, no exitTo
      animator.update(1.5);
      expect(animator.timelinePosition).toBeCloseTo(7, 1);

      animator.play(AnimalClip.Idle);
      animator.update(0.15);

      // Running backwards through the roll rather than jumping out of it.
      expect(animator.timelinePosition).toBeLessThan(7);
      expect(animator.timelinePosition).toBeGreaterThanOrEqual(6);
      animator.dispose();
    });

    it('leaves a long pose in about as long as a short one', () => {
      // «احيانا تتاخر الحركات وتتفعل مرة واحدة». The exit travels the clip's
      // own timeline — which is what keeps it from inventing a broken pose —
      // and it used to travel it at the speed it was drawn. On the real model
      // the roll-over window is 8.40 s long, so asking a rolled-over dog for
      // anything bought eight seconds of it un-rolling first.
      //
      // Both of these leave a pose and arrive at Idle. The point is that the
      // roll (1 s of timeline) does not cost two and a half times what the
      // sit's animated exit (1 s forward) costs; both land inside the budget.
      const reached = (first: AnimalClip): number => {
        const animator = new AnimalAnimator(
          new Object3D(),
          [createTimeline('Doggo|Action')],
          clipMap,
          silentLogger(),
        );
        animator.play(first, { loop: false });
        animator.update(3);
        animator.play(AnimalClip.Idle);
        // One frame short of half a second: enough for any exit here, and far
        // too little for one played at the speed it was animated.
        animator.update(0.45);
        const where = animator.timelinePosition;
        animator.dispose();
        return where;
      };

      for (const pose of [AnimalClip.RollOver, AnimalClip.LieDown]) {
        // Inside Idle's own window: the exit is done and the new clip is running.
        expect(reached(pose), `${pose} is still unwinding`).toBeGreaterThanOrEqual(8);
        expect(reached(pose)).toBeLessThanOrEqual(11);
      }
    });

    it('needs no exit transition when leaving a looping state', () => {
      const animator = new AnimalAnimator(
        new Object3D(),
        [createTimeline('Doggo|Action')],
        clipMap,
        silentLogger(),
      );
      animator.play(AnimalClip.Idle, { loop: true });

      animator.play(AnimalClip.LieDown, { loop: false });

      expect(animator.transitioning).toBe(false);
      expect(animator.timelinePosition).toBeCloseTo(2, 5);
      animator.dispose();
    });
  });

  it('exposes the untrimmed timeline so it can be inspected', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(
      root,
      [createTimeline('Doggo|Action')],
      { [AnimalClip.Idle]: { clip: 'Doggo|Action', from: 0, to: 5 } },
      silentLogger(),
    );

    expect(animator.timelineDuration).toBeCloseTo(12, 5);
    animator.dispose();
  });

  it('reports no timeline for models that ship named clips', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(
      root,
      [createTimeline('Walk')],
      { [AnimalClip.Walk]: 'Walk' },
      silentLogger(),
    );

    expect(animator.timelineDuration).toBe(0);
    animator.dispose();
  });

  it('clears the current clip when scrubbing, and resumes on the next play', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(
      root,
      [createTimeline('Doggo|Action')],
      {
        [AnimalClip.Idle]: { clip: 'Doggo|Action', from: 0, to: 5 },
        [AnimalClip.LieDown]: { clip: 'Doggo|Action', from: 6, to: 8 },
      },
      silentLogger(),
    );

    animator.play(AnimalClip.Idle);
    animator.scrub(9.5);
    expect(animator.playing).toBeUndefined();

    animator.play(AnimalClip.LieDown);
    expect(animator.playing).toBe(AnimalClip.LieDown);
    animator.dispose();
  });

  it('clamps a scrub past the end of the timeline', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(
      root,
      [createTimeline('Doggo|Action')],
      { [AnimalClip.Idle]: { clip: 'Doggo|Action', from: 0, to: 5 } },
      silentLogger(),
    );

    expect(() => animator.scrub(9999)).not.toThrow();
    expect(() => animator.scrub(-5)).not.toThrow();
    animator.dispose();
  });

  it('tracks which clip is currently playing', () => {
    const root = new Object3D();
    const animator = new AnimalAnimator(
      root,
      [createTimeline('Doggo|Action')],
      {
        [AnimalClip.Idle]: { clip: 'Doggo|Action', from: 0, to: 5 },
        [AnimalClip.LieDown]: { clip: 'Doggo|Action', from: 6, to: 8 },
      },
      silentLogger(),
    );

    animator.play(AnimalClip.Idle);
    expect(animator.playing).toBe(AnimalClip.Idle);

    animator.play(AnimalClip.LieDown);
    animator.update(0.5);
    expect(animator.playing).toBe(AnimalClip.LieDown);

    animator.dispose();
  });
});
