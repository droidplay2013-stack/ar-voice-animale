import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import type { MusicPulse } from '@/audio/MusicAnalyser';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { MoodBurst } from '@/fx/MoodBurst';
import { PARTY_LINES } from '@/config/partyLines';
import { PartySession } from './PartySession';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

function pulse(overrides: Partial<MusicPulse> = {}): MusicPulse {
  return {
    live: false,
    bass: 0,
    mid: 0,
    high: 0,
    energy: 0,
    beat: 0,
    bassPeak: 0,
    bassRaw: 0,
    frequency: new Uint8Array(0),
    peakHz: 0,
    ...overrides,
  };
}

/** Fires `count` complete beats: over the line, then back under it. */
function beats(session: PartySession, count: number): void {
  for (let i = 0; i < count; i++) {
    session.update(1 / 60, pulse({ beat: 1, energy: 0.5 }));
    session.update(1 / 60, pulse({ beat: 0, energy: 0.5 }));
  }
}

function makeSession(): { session: PartySession; lines: string[] } {
  const lines: string[] = [];
  const session = new PartySession(silent(), { onLine: (line) => lines.push(line) });
  return { session, lines };
}

describe('the genie asking for music', () => {
  it('invites the child the moment the party opens', () => {
    const { session, lines } = makeSession();

    session.start();

    // The invitation is the whole point of the waiting mood, and it happens to
    // be the mood the party is already in — a guard on the mood alone would
    // swallow exactly the line the child needs to hear.
    expect(lines).toEqual([PARTY_LINES.invite]);
    expect(session.currentMood).toBe('waiting');
    session.dispose();
  });

  it('asks to dance once the music starts, and only once', () => {
    const { session, lines } = makeSession();
    session.start();
    lines.length = 0;

    for (let i = 0; i < 120; i++) session.update(1 / 60, pulse({ energy: 0.5 }));

    // The line is spoken aloud. Announcing it every frame would restart the
    // recording sixty times a second.
    expect(lines).toEqual([PARTY_LINES.dance]);
    expect(session.currentMood).toBe('dancing');
    session.dispose();
  });

  it('goes back to asking when the music stops', () => {
    const { session, lines } = makeSession();
    session.start();
    for (let i = 0; i < 30; i++) session.update(1 / 60, pulse({ energy: 0.5 }));
    lines.length = 0;

    for (let i = 0; i < 30; i++) session.update(1 / 60, undefined);

    // Stopping needs no ending animation: every motion is a function of the
    // sound, so silence settles the scene by itself.
    expect(lines).toEqual([PARTY_LINES.invite]);
    expect(session.currentMood).toBe('waiting');
    session.dispose();
  });

  it('treats room noise as silence rather than as music', () => {
    const { session, lines } = makeSession();
    session.start();
    lines.length = 0;

    for (let i = 0; i < 60; i++) session.update(1 / 60, pulse({ energy: 0.01 }));

    // A phone microphone reports a constant trickle. Without the floor the
    // genie would flip between asking and dancing in a quiet room.
    expect(lines).toEqual([]);
    expect(session.currentMood).toBe('waiting');
    session.dispose();
  });
});

describe('the marks around the genie', () => {
  it('sends up the occasional question while it waits', () => {
    const pop = vi.spyOn(MoodBurst.prototype, 'pop');
    const { session } = makeSession();
    session.start();
    pop.mockClear();

    for (let i = 0; i < 60 * 6; i++) session.update(1 / 60, undefined);

    // Waiting still has to look alive; a motionless genie reads as broken.
    expect(pop.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(pop.mock.calls.length).toBeLessThan(6);
    session.dispose();
  });

  it('counts one beat once, however many frames it spans', () => {
    const { session } = makeSession();
    session.start();
    const pop = vi.spyOn(MoodBurst.prototype, 'pop');
    pop.mockClear();

    for (let i = 0; i < 20; i++) session.update(1 / 60, pulse({ beat: 1, energy: 0.5 }));

    // `beat` is a decaying level, not an event. Without the edge latch a single
    // drum hit becomes a continuous spray of symbols.
    expect(pop).not.toHaveBeenCalled();
    session.dispose();
  });

  it('pops a mark every few beats rather than on each one', () => {
    const { session } = makeSession();
    session.start();
    const pop = vi.spyOn(MoodBurst.prototype, 'pop');
    pop.mockClear();

    beats(session, 8);

    expect(pop).toHaveBeenCalledTimes(4);
    session.dispose();
  });

  it('is safe to dispose without ever having started', () => {
    const { session } = makeSession();
    expect(() => session.dispose()).not.toThrow();
  });
});

describe('the genie as a performer', () => {
  /** The guide group, which the session moves around the arena. */
  function guideOf(session: PartySession) {
    return session.object3D.children[1]!;
  }

  /**
   * How far from the arena's centre, along the ground.
   *
   * Horizontal on purpose: the genie hovers 28 cm up, so a plain distance from
   * the origin is never zero and every "is it centred" check would pass.
   */
  function outFromCentre(session: PartySession): number {
    const at = guideOf(session).position;
    return Math.hypot(at.x, at.z);
  }

  it('sits still at the centre while it waits', () => {
    const { session } = makeSession();
    session.start();

    for (let i = 0; i < 180; i++) session.update(1 / 60, undefined);

    // Waiting, it has to look like it is *asking*, not performing: the child
    // must be able to find it, and a moving target is harder to address.
    expect(guideOf(session).position.x).toBeCloseTo(0, 5);
    expect(guideOf(session).position.z).toBeCloseTo(0, 5);
    session.dispose();
  });

  it('travels round the stage once the music is on', () => {
    const { session } = makeSession();
    session.start();

    // Sampled over half a minute and measured as a *spread*, not as the gap
    // between two consecutive readings. The wander picks targets at random, so
    // two in a row are sometimes close together and a two-sample test fails
    // perhaps one run in five — a flaky test is worse than no test, because it
    // teaches everyone to re-run rather than to look.
    const seen: { x: number; z: number }[] = [];
    for (let i = 0; i < 60 * 30; i++) {
      session.update(1 / 60, pulse({ energy: 0.6 }));
      if (i % 30 === 0) {
        const at = guideOf(session).position;
        seen.push({ x: at.x, z: at.z });
      }
    }

    let widest = 0;
    for (const a of seen) {
      for (const b of seen) widest = Math.max(widest, Math.hypot(a.x - b.x, a.z - b.z));
    }

    // A singer who never leaves one spot is a singer standing still.
    expect(widest).toBeGreaterThan(0.1);
    session.dispose();
  });

  it('stays well inside the arena rather than circling its rim', () => {
    const { session } = makeSession();
    session.start();

    let furthest = 0;
    for (let i = 0; i < 60 * 20; i++) {
      session.update(1 / 60, pulse({ energy: 1 }));
      furthest = Math.max(furthest, outFromCentre(session));
    }

    // The rim is where the light columns stand: circling it would hide the
    // performer behind them for half of every lap.
    expect(furthest).toBeLessThan(0.9 * 0.6);
    session.dispose();
  });

  it('comes back to the middle when the music stops', () => {
    const { session } = makeSession();
    session.start();
    for (let i = 0; i < 120; i++) session.update(1 / 60, pulse({ energy: 0.6 }));

    for (let i = 0; i < 10; i++) session.update(1 / 60, undefined);

    expect(outFromCentre(session)).toBeCloseTo(0, 5);
    session.dispose();
  });

  it('scales the stage and the dancer on separate dials', () => {
    const { session } = makeSession();
    session.start();

    session.setScale(2, 1);
    const stageOnly = guideOf(session).scale.x;
    session.setScale(2, 1.5);

    // The genie's dial multiplies the stage's rather than replacing it, so
    // growing the arena grows the dancer with it and the composition survives.
    expect(stageOnly).toBeCloseTo(2, 5);
    expect(guideOf(session).scale.x).toBeCloseTo(3, 5);
    session.dispose();
  });
});

describe('keeping out of the child\u2019s face', () => {
  function guide(session: PartySession) {
    return session.object3D.children[1]!;
  }

  /** A camera standing at the near edge of the arena, looking in. */
  function viewerAt(x: number, z: number): PerspectiveCamera {
    const camera = new PerspectiveCamera();
    camera.position.set(x, 1.4, z);
    camera.updateMatrixWorld(true);
    return camera;
  }

  it('never comes nearer to the child than the middle of the stage', () => {
    const { session } = makeSession();
    session.start();
    // Standing right at the arena's edge, which is the hard case: from here
    // half the stage is nearer to them than its own centre is.
    const camera = viewerAt(0, 0.45);
    const centreDistance = 0.45;

    let closest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 60 * 60; i++) {
      session.update(1 / 60, pulse({ energy: 0.7, beat: i % 30 === 0 ? 1 : 0 }), camera);
      const at = guide(session).position;
      closest = Math.min(closest, Math.hypot(at.x - camera.position.x, at.z - camera.position.z));
    }

    // The genie keeps to the far half, so it can only ever be further away than
    // the middle of the stage. A face 30 cm across at 40 cm fills the screen and
    // the dance floor vanishes behind it; a minute of wandering is long enough
    // to find any draw that would have done it.
    expect(closest).toBeGreaterThanOrEqual(centreDistance - 0.02);
    session.dispose();
  });

  it('keeps to the far half wherever the child moves to', () => {
    const { session } = makeSession();
    session.start();

    // Watched from the opposite side: the far half is now the other one, and
    // the rule has to follow the child rather than a fixed direction.
    const camera = viewerAt(0.5, -0.5);
    let worst = -Infinity;
    for (let i = 0; i < 60 * 30; i++) {
      session.update(1 / 60, pulse({ energy: 0.7 }), camera);
      const at = guide(session).position;
      // Positive means the genie is on the child's side of the centre.
      worst = Math.max(worst, at.x * 0.5 + at.z * -0.5);
    }

    expect(worst).toBeLessThan(0.02);
    session.dispose();
  });

  it('does not retrace the same path twice', () => {
    const camera = viewerAt(0, 1.4);
    const paths = [0, 1].map(() => {
      const { session } = makeSession();
      session.start();
      const seen: number[] = [];
      for (let i = 0; i < 60 * 12; i++) {
        session.update(1 / 60, pulse({ energy: 0.7 }), camera);
        if (i % 60 === 0) seen.push(guide(session).position.x);
      }
      session.dispose();
      return seen;
    });

    // The whole point of a wander over an orbit: a fixed circle reads as a
    // fairground ride, and a child can predict where it goes next.
    expect(paths[0]).not.toEqual(paths[1]);
  });

  it('stays inside the arena however long it wanders', () => {
    const { session } = makeSession();
    session.start();
    const camera = viewerAt(0, 2);

    let furthest = 0;
    for (let i = 0; i < 60 * 40; i++) {
      session.update(1 / 60, pulse({ energy: 1 }), camera);
      const at = guide(session).position;
      furthest = Math.max(furthest, Math.hypot(at.x, at.z));
    }

    expect(furthest).toBeLessThan(0.9 * 0.5);
    session.dispose();
  });
});

describe('dancing to the microphone', () => {
  const run = (session: PartySession, seconds: number, energy: number): void => {
    for (let i = 0; i < seconds * 60; i++) session.update(1 / 60, pulse({ live: true, energy }));
  };

  it('keeps dancing while the child takes a breath, and stops when the singing has', () => {
    const { session } = makeSession();
    session.start();
    run(session, 1, 0.3);
    run(session, 3, 0);
    expect(session.currentMood).toBe('dancing');
    run(session, 2, 0);
    expect(session.currentMood).toBe('waiting');
    session.dispose();
  });

  it('says each of its lines once, however often the singing stops', () => {
    const { session, lines } = makeSession();
    session.start();
    lines.length = 0;
    for (let i = 0; i < 3; i++) {
      run(session, 1, 0.3);
      run(session, 5, 0);
    }
    expect(lines).toEqual([PARTY_LINES.dance, PARTY_LINES.invite]);
    session.dispose();
  });
});
