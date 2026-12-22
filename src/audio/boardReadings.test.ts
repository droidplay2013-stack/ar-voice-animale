import { describe, expect, it } from 'vitest';
import { BoardEar, type BoardReading, parseReading } from './boardReadings';

/** A quiet room: a little noise, few crossings. */
const QUIET: BoardReading = { level: 8, zcr: 3, peak: 14 };

/** Feeds `count` identical readings and returns the last answer. */
function hold(ear: BoardEar, reading: BoardReading, count: number) {
  let last = ear.hear(reading);
  for (let i = 1; i < count; i += 1) last = ear.hear(reading);
  return last;
}

/** Settles the ear on a room, so an onset has something to stand out from. */
function settle(ear: BoardEar, reading = QUIET, count = 20): void {
  hold(ear, reading, count);
}

/**
 * Strikes once and lets the room come back, returning what was heard.
 *
 * **A verdict now arrives four windows after the strike, not on it.** The rule
 * that decides a hit is «did it finish?», and that question cannot be put to
 * the window the strike arrived in — see `TAIL_WINDOWS`. So every test of a hit
 * has to hand over the quiet that followed it as well, which is also the honest
 * shape of the evidence: a single reading never was enough to know.
 */
function strike(ear: BoardEar, hit: BoardReading, after = QUIET) {
  let clap = false;
  let snap = false;
  for (const reading of [hit, after, after, after, after]) {
    const sound = ear.hear(reading);
    clap = clap || sound.clap;
    snap = snap || sound.snap;
  }
  return { clap, snap };
}

describe('reading the board protocol', () => {
  it('reads a well-formed line', () => {
    expect(parseReading('R 120 44 300')).toEqual({ level: 120, zcr: 44, peak: 300 });
    // Whatever whitespace a serial port happens to deliver.
    expect(parseReading('  R   120  44 300  \r\n')).toEqual({ level: 120, zcr: 44, peak: 300 });
  });

  it('refuses anything that is not one, rather than reading it as silence', () => {
    // A reading of zero is a claim about the room. Each of these is the absence
    // of a claim, and the difference matters: a boot banner must not be heard
    // as a sudden hush.
    for (const line of [
      '',
      'R',
      'R 120 44',
      'R 120 44 300 9',
      'Arduino Nano 33 BLE Sense ready',
      'R one two three',
      'R 120 -4 300',
      'R 120 44 NaN',
      ' 120 44 300',
    ]) {
      expect(parseReading(line), `"${line}" was read as a reading`).toBeUndefined();
    }
  });
});

describe('what the board hears', () => {
  it('scales loudness against the loudest this child has been', () => {
    const ear = new BoardEar();
    settle(ear);
    // Louder than the room, by a lot.
    const shout = hold(ear, { level: 600, zcr: 20, peak: 800 }, 3);
    expect(shout.level).toBeGreaterThan(0.5);

    // And quiet is quiet, not merely quieter.
    const after = hold(ear, QUIET, 3);
    expect(after.level).toBe(0);
  });

  it('hears a clap as a clap', () => {
    const ear = new BoardEar();
    settle(ear);
    // Two palms, against a room whose peak is fourteen: a jump of sixty-four,
    // which is nobody's fingertip.
    const hit = strike(ear, { level: 150, zcr: 18, peak: 900 });
    expect(hit.clap).toBe(true);
    expect(hit.snap).toBe(false);
  });

  it('hears a snap as a snap, because a fingertip moves little air', () => {
    // **Not by crossings and not by shape.** Both were tried on this question
    // and neither can answer it — the crossing rule could never fire, and the
    // crest factor turned out to interleave the two completely once the gain
    // stopped moving. See `CLAP_JUMP`. What is left is how much air moved.
    const ear = new BoardEar();
    settle(ear);
    // A hit, clearly — five times the room's peak — but nothing like two palms.
    const hit = strike(ear, { level: 20, zcr: 18, peak: 70 });
    expect(hit.snap).toBe(true);
    expect(hit.clap).toBe(false);
  });

  it('is not fooled by a bright window into calling a clap a snap', () => {
    // The falsification of the first rule, kept as a test: crossings must not
    // decide this, or a clap in a hissy room becomes a snap.
    const ear = new BoardEar();
    settle(ear);
    const hit = strike(ear, { level: 150, zcr: 200, peak: 900 });
    expect(hit.clap).toBe(true);
    expect(hit.snap).toBe(false);
  });

  it('is not fooled by a thin window into calling a snap a clap', () => {
    // The falsification of the *second* rule. A crest factor decided this for
    // one commit, on the reasoning that the briefer burst towers further over
    // its own RMS. Measured with the gain held still, it does not: the crests
    // of a loud clap, a soft clap, a loud snap and a soft snap came out 8.7,
    // 7.5, 7.8 and 3.9 — interleaved, with the quietest snap lowest of all.
    // This reading has a snap's crest of eleven and a clap's loudness, and a
    // clap is what it must be called.
    const ear = new BoardEar();
    settle(ear);
    const hit = strike(ear, { level: 80, zcr: 18, peak: 900 });
    expect(hit.clap).toBe(true);
    expect(hit.snap).toBe(false);
  });

  it('fires a hit once, not for as long as it is loud', () => {
    // Each noise is bound to a trick. A clap that reports true for six frames
    // is six jumps, and the lockout is the whole reason the dog jumps once.
    const ear = new BoardEar();
    settle(ear);

    let hits = 0;
    for (let i = 0; i < 20; i += 1) {
      // The strike, then the room, over and over: one hit's worth of noise.
      const answer = ear.hear(i === 0 ? { level: 150, zcr: 18, peak: 900 } : QUIET);
      if (answer.clap || answer.snap) hits += 1;
    }
    expect(hits).toBe(1);
  });

  it('does not hear speech as a clap', () => {
    // A syllable is about twice its neighbours. A trick must cost more than
    // talking, or a child describing the dog sets it off.
    const ear = new BoardEar();
    settle(ear);

    let hits = 0;
    for (let i = 0; i < 40; i += 1) {
      // Alternating loud and quiet, as syllables are.
      const loud = i % 2 === 0;
      const answer = ear.hear({
        level: loud ? 160 : 70,
        zcr: loud ? 30 : 20,
        peak: loud ? 240 : 120,
      });
      if (answer.clap || answer.snap) hits += 1;
    }
    expect(hits).toBe(0);
  });

  it('wants a hit to be over, not merely sudden', () => {
    // The rule the speech test taught. The same jump in peak and the same
    // crossings as the clap above — and it is still there four windows later,
    // which is what a sustained sound does and what a crack cannot.
    const ear = new BoardEar();
    settle(ear);
    const sustainedButLoud = strike(
      ear,
      { level: 700, zcr: 18, peak: 900 },
      { level: 700, zcr: 18, peak: 900 },
    );
    expect(sustainedButLoud.clap).toBe(false);
    expect(sustainedButLoud.snap).toBe(false);
  });

  it('hears a whistle, because a whistle holds its pitch', () => {
    const ear = new BoardEar();
    settle(ear);
    // Sustained, in the band, and barely wandering — about 1.4 kHz.
    const held = hold(ear, { level: 400, zcr: 56, peak: 520 }, 10);
    expect(held.whistle).toBeGreaterThan(0.3);
    expect(held.blow).toBe(0);
  });

  it('hears breath as breath, at the same loudness and the same band', () => {
    // The pair the counting alone cannot separate. Everything here matches the
    // whistle above except that the crossings wander, which is what turbulence
    // does and what a near-sine does not.
    const ear = new BoardEar();
    settle(ear);

    // Long enough to be believed: breath has to wander for five windows in a
    // row before it counts, because speech wanders too and only breath keeps
    // it up. See `BLOW_HOLD`.
    const wander = [40, 72, 51, 88, 44, 95, 61, 79, 48, 90];
    let last = ear.hear({ level: 400, zcr: 60, peak: 520 });
    for (let round = 0; round < 2; round += 1) {
      for (const zcr of wander) last = ear.hear({ level: 400, zcr, peak: 520 });
    }

    expect(last.blow).toBeGreaterThan(0.3);
    expect(last.whistle).toBe(0);
  });

  it('hears a steady voice as neither', () => {
    // Below the band. A child holding a vowel is sustained and fairly steady,
    // and is not a whistle — it is the thing the effects must ignore.
    const ear = new BoardEar();
    settle(ear);
    const held = hold(ear, { level: 400, zcr: 14, peak: 520 }, 10);
    expect(held.whistle).toBe(0);
    expect(held.blow).toBe(0);
  });

  it('waits before believing a sustained sound', () => {
    // One loud window is a hit, not a held note. Deciding on the first makes
    // every clap a short whistle as well.
    //
    // Note what is doing the waiting here: the ring of crossings still holds
    // five quiet windows, so its mean is below the whistle band whatever the
    // sustain counter says. The counter's own case is the test below.
    const ear = new BoardEar();
    settle(ear);
    const first = ear.hear({ level: 400, zcr: 56, peak: 520 });
    expect(first.whistle).toBe(0);
    expect(first.blow).toBe(0);
  });

  it('does not re-believe a whistle the instant it comes back', () => {
    // The sustain counter's own case, and the one that exposed it as untested:
    // every threshold in this file was falsified, and lowering the counter to
    // one broke nothing, because the ring above was covering for it.
    //
    // Here the ring is already full of a whistle's own crossings — only the
    // loudness broke, for a single window, as a breath wavers. Without the
    // counter the effect switches straight back on, and a whistle held through
    // a waver flickers at the floor instead of easing across it.
    const whistling = { level: 400, zcr: 56, peak: 520 };
    const ear = new BoardEar();
    settle(ear);
    expect(hold(ear, whistling, 10).whistle).toBeGreaterThan(0.3);

    // One window below the floor, then the same note again.
    ear.hear({ level: 8, zcr: 56, peak: 14 });
    const straightBack = ear.hear(whistling);
    expect(straightBack.whistle).toBe(0);

    // And back within a tenth of a second, not held off for long.
    const recovered = hold(ear, whistling, 4);
    expect(recovered.whistle).toBeGreaterThan(0.3);
  });

  it('forgets the room when a board is plugged back in', () => {
    // A reconnected board may be in another room, or the same room at another
    // gain. Carrying the old running peak across makes the first seconds read
    // either deaf or deafening.
    const ear = new BoardEar();
    hold(ear, { level: 900, zcr: 20, peak: 1000 }, 10);
    ear.forget();

    // Against a fresh scale, an ordinary sound is ordinary again rather than
    // being measured against a shout that happened before the cable moved.
    settle(ear);
    const answer = hold(ear, { level: 300, zcr: 20, peak: 400 }, 3);
    expect(answer.level).toBeGreaterThan(0);
  });
});
