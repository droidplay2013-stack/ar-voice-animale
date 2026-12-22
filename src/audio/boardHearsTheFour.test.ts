import { describe, expect, it } from 'vitest';
import { ArduinoLoop, SAMPLES } from './arduinoLoop';
import { digitise, TrimPot } from './ArduinoTransport';
import { BoardEar, parseReading } from './boardReadings';

/**
 * The whole simulated chain, driven by made-up noises.
 *
 * **The test that was missing, and the reason «لا اكتشاف دقيق» went unnoticed.**
 * Every piece of this path had tests — `arduinoLoop.test.ts` checks the
 * arithmetic against the sketch, `boardReadings.test.ts` checks the judgement
 * against hand-written readings — and the path as a whole had none. So a
 * judgement written for readings nobody ever produced passed every test it had,
 * while a snap was reported as a clap a hundred times out of a hundred.
 *
 * Hand-written readings are the trap: `{ level: 150, zcr: 95, peak: 900 }` is a
 * plausible-looking snap and no microphone on earth produces it. These tests
 * start from a waveform instead and run it through the real four steps —
 * `TrimPot` → `digitise` → `ArduinoLoop` → `BoardEar` — so a threshold can only
 * pass if it works on numbers the board actually sends.
 */

const RATE = 48000;
const SPAN = Math.round(0.02 * RATE);

/**
 * Noise from a seed, not from `Math.random`.
 *
 * Three of these tests drive the chain with noise, and two of their answers sit
 * near a threshold: whether forty windows of breath ever *coincidentally* hold
 * a steady crossing count is a dice roll, and with the real random source this
 * file passed eleven runs in twelve. A test that fails one time in twelve is
 * worse than no test — it teaches you to re-run it. Seeded, the same forty
 * windows arrive every time, so a failure means the chain changed.
 *
 * Still real noise: mulberry32 over a fixed seed is as unsteady as breath is.
 */
function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Heard {
  readonly clap: number;
  readonly snap: number;
  readonly whistle: number;
  readonly blow: number;
  readonly loudest: number;
  readonly lines: readonly string[];
}

/** Runs a generator through the real chain and counts what came out. */
function hear(windows: number, gen: (t: number) => number): Heard {
  const pot = new TrimPot();
  const loop = new ArduinoLoop();
  const ear = new BoardEar();
  const counts = new Int16Array(SAMPLES);
  const lines: string[] = [];
  let clap = 0;
  let snap = 0;
  let whistle = 0;
  let blow = 0;
  let loudest = 0;

  for (let w = 0; w < windows; w++) {
    const buf = new Float32Array(SPAN);
    for (let i = 0; i < SPAN; i++) buf[i] = gen((w * SPAN + i) / RATE);
    const digits = digitise(pot.apply(buf), counts);
    if (!digits) continue;
    const line = loop.window(digits);
    lines.push(line);
    const reading = parseReading(line);
    if (!reading) continue;
    const sound = ear.hear(reading);
    if (sound.clap) clap += 1;
    if (sound.snap) snap += 1;
    if (sound.whistle > 0) whistle += 1;
    if (sound.blow > 0) blow += 1;
    if (sound.level > loudest) loudest = sound.level;
  }
  return { clap, snap, whistle, blow, loudest, lines };
}

/** The room, always there under everything. */
function room(seed = 7): () => number {
  const rand = noise(seed);
  return () => (rand() - 0.5) * 0.004;
}

/** A band of sines, normalised so `amplitude` is the real amplitude. */
function band(lo: number, hi: number, parts = 12): (t: number) => number {
  const hz: number[] = [];
  for (let i = 0; i < parts; i++) hz.push(lo + ((hi - lo) * i) / (parts - 1));
  const raw = (t: number): number =>
    hz.reduce((sum, f, i) => sum + Math.sin(2 * Math.PI * f * t + i), 0);
  let top = 0;
  for (let k = 0; k < 4000; k++) top = Math.max(top, Math.abs(raw(k / RATE)));
  return (t) => raw(t) / top;
}

const thump = band(300, 2500);

/**
 * Breath, as a one-pole low pass over noise.
 *
 * **White noise is the one breath nobody makes.** The blow a child aims at a
 * phone is wind at a microphone, and wind at a microphone is almost all below
 * 200 Hz — measured, twenty-one crossings a window against hissy breath's
 * eighty-eight. That is the blow that went unheard for as long as the rule had
 * a lower bound on the count, and the reason it is the one tested first here.
 */
function breathing(cut: number, amplitude: number, seed = 5): () => number {
  const rand = noise(seed);
  const keep = Math.exp((-2 * Math.PI * cut) / RATE);
  let held = 0;
  return () => {
    held = keep * held + (1 - keep) * (rand() - 0.5) * 2;
    return held * amplitude * 8;
  };
}
const crack = band(2500, 7000);

/** One hit at 0.3 s, over a quiet room. */
function hit(
  shape: (t: number) => number,
  ms: number,
  tau: number,
  amplitude: number,
  seed = 7,
): (t: number) => number {
  const hiss = room(seed);
  return (t) => {
    const at = t - 0.3;
    if (at >= 0 && at < ms / 1000) return shape(at) * amplitude * Math.exp(-at / (tau / 1000));
    return hiss();
  };
}

describe('what the simulated board hears, from a waveform', () => {
  it('hears nothing at all in a quiet room', () => {
    // **The bug this is here to stop.** A silent room reports `R 1 0 2`, and a
    // purely relative scale read that as full volume: the meter pinned and the
    // letter grew with nobody in the room.
    const heard = hear(40, room());

    expect(heard.loudest).toBe(0);
    expect(heard.clap + heard.snap + heard.whistle + heard.blow).toBe(0);
  });

  it('gives the judgement numbers it can actually divide', () => {
    // The pot's whole justification. Without it a hit's RMS lands on one to six
    // ADC counts, `ArduinoLoop` truncates to integers as the sketch does, and
    // every crest factor downstream is quantisation noise.
    const heard = hear(40, hit(thump, 2.5, 0.8, 0.9));
    const levels = heard.lines.map((line) => parseReading(line)?.level ?? 0);

    // Measured at 39 with the pot, and at 5 without it — and `ArduinoLoop`
    // truncates to integers, so five counts is one significant figure.
    expect(Math.max(...levels)).toBeGreaterThan(30);
  });

  it('hears a clap once, at arm’s length and across a room', () => {
    for (const amplitude of [0.4, 0.9]) {
      const heard = hear(40, hit(thump, 2.5, 0.8, amplitude));
      expect(heard.clap + heard.snap, `amplitude ${amplitude}`).toBe(1);
      expect(heard.whistle + heard.blow, `amplitude ${amplitude}`).toBe(0);
    }
  });

  it('hears a snap as a snap, by how little air a fingertip moves', () => {
    // **A snap at 0.9 was what this test used to ask for, and 0.9 is a clap.**
    // The old rule read shape and did not care how loud the thing was, so the
    // test could hand it a fingertip with the force of two palms and expect the
    // right answer. The rule now reads loudness, because loudness is the one
    // thing that actually separates them (see `CLAP_JUMP`), so the test has to
    // hand it a snap's strength as well as a snap's shape.
    const heard = hear(40, hit(crack, 1.0, 0.3, 0.25));

    expect(heard.snap).toBe(1);
    expect(heard.clap).toBe(0);
  });

  it('cannot tell a soft clap from a hard snap, and says so', () => {
    // **The limit, written down rather than hidden.** Two palms meeting gently
    // and a fingertip cracking hard put the same amount of air in the room, and
    // the board is given three numbers at ten thousand samples a second: the
    // brightness that would separate them is above its Nyquist and gone. What
    // it can always tell is that *something was struck*, and that is what this
    // asserts. A wrong lamp is a wrong lamp; a silent board is a child
    // concluding the game is broken.
    for (const shape of [thump, crack]) {
      const heard = hear(40, hit(shape, 1.8, 0.5, 0.3));
      expect(heard.clap + heard.snap).toBe(1);
    }
  });

  it('calls a far-off snap a clap rather than dropping it', () => {
    // **The measured boundary, and it is a probability rather than a line.** A
    // snap at mid-distance lands on a crest of 9.4 to 10.2 against the clap's
    // 7.8 to 8.9, so `SNAP_CREST` at 9.0 separates them — but the room's hiss
    // joins the window's RMS and moves the crest by enough, often enough, that
    // some of those snaps come out the clap side. Run thirty times, this
    // assertion holds and the strict one does not.
    //
    // It is the right failure of the two available. The wrong lamp says the
    // board heard something and read it generously; a dropped hit says the
    // board is broken, and a child would stop trying.
    const heard = hear(40, hit(crack, 1.0, 0.3, 0.4));

    expect(heard.clap + heard.snap).toBe(1);
    expect(heard.whistle + heard.blow).toBe(0);
  });

  it('still hears a quiet hit, because a peak survives what an RMS does not', () => {
    // A hit at a sixth of full scale — a soft clap across a room — has a window
    // RMS of about thirteen counts, which is the room's own order of magnitude.
    // Its *peak* is over a hundred against the room's sixteen, and that is the
    // number the hit is found by. See `HIT_PEAK_FLOOR`.
    for (const shape of [thump, crack]) {
      const heard = hear(40, hit(shape, 1.5, 0.5, 0.15));

      expect(heard.clap + heard.snap).toBe(1);
      // And nothing sustained: a hit is not a blow, however it is found.
      expect(heard.whistle + heard.blow).toBe(0);
    }
  });

  it('hears a held whistle, and holds it', () => {
    const hiss = room();
    const heard = hear(40, (t) => 0.3 * Math.sin(2 * Math.PI * 1600 * t) + hiss());

    expect(heard.whistle).toBeGreaterThan(25);
    expect(heard.blow).toBe(0);
    expect(heard.clap + heard.snap).toBe(0);
  });

  it('hears the blow a child actually makes, right at the microphone', () => {
    // **The one that was simply missing.** A blow at the mouth is low — about
    // twenty crossings a window — and the rule wanted thirty-two before it
    // would call anything breath, so «انفخ» did nothing at all. Nothing about
    // the loudness was wrong; it was being asked the wrong question.
    const near = breathing(100, 0.5);
    const heard = hear(40, () => near());

    // Of forty windows: ten go to filling the steadiness history, four to
    // believing the sound is sustained, five more to believing the turbulence
    // is breath and not a syllable — and **every one of the remaining
    // twenty-seven must be a blow**, not merely most of them.
    //
    // **The bar used to be «more than twenty» and that is what hid the fault.**
    // A blow at the mouth wanders right up against `WANDER_SHARE`, so with the
    // ceiling a shade too low it stepped outside every few windows, `turbulent`
    // reset, and five in a row had to be earned again — twenty-one windows of
    // twenty-seven, which cleared the old bar and left the lamp flickering too
    // briefly to see. A blow is unbroken or it is not heard; the test now says
    // so, with one window of slack for the arithmetic and none for a gap.
    expect(heard.blow).toBeGreaterThanOrEqual(26);
    expect(heard.whistle).toBe(0);
    expect(heard.clap + heard.snap).toBe(0);
  });

  it('hears hissy breath as breath too, further from the mouth', () => {
    // The other end of the same effect: across a table the low air never
    // arrives and what is left is hiss. Both must be a blow, and the bar is
    // lower here honestly — hiss has a very regular crossing count, so a few
    // windows in forty sit inside the steady zone and read as nothing.
    const far = breathing(3000, 0.3);
    const heard = hear(40, () => far());

    expect(heard.blow).toBeGreaterThan(20);
    expect(heard.whistle).toBe(0);
  });

  it('does not hear talking as breath, however long it goes on', () => {
    // **The fault that was worse than the missing blow.** Speech is sustained
    // and its crossing count wanders, which is what the old rule asked of
    // breath — so forty-seven windows in seventy-one of ordinary speech were
    // reported as a blow, and a child describing the dog blew the candle out.
    // Speech wanders *differently*: it swings between a voiced syllable at ten
    // crossings and a fricative at over a hundred, which is more than twice its
    // own mean. See `WANDER_SHARE`.
    const hiss = noise(21);
    let at = 0;
    const heard = hear(80, () => {
      at += 1 / RATE;
      const phoneme = Math.floor(at / 0.12) % 5;
      if (phoneme === 2 || phoneme === 4) return (hiss() - 0.5) * 2 * 0.12;
      const f0 = [170, 210, 0, 240, 0][phoneme] ?? 200;
      return (
        0.3 *
        (Math.sin(2 * Math.PI * f0 * at) +
          0.5 * Math.sin(2 * Math.PI * f0 * 3 * at) +
          0.3 * Math.sin(2 * Math.PI * f0 * 5 * at))
      );
    });

    expect(heard.blow).toBe(0);
    expect(heard.whistle).toBe(0);
  });

  it('hears a voice as none of the four', () => {
    // The one that matters most for the dog: a child saying «اجلس» must not
    // set a trick off, and speech is both sustained and loud.
    const hiss = room();
    const heard = hear(40, (t) =>
      0.3 * (Math.sin(2 * Math.PI * 200 * t) + 0.4 * Math.sin(2 * Math.PI * 600 * t)) + hiss(),
    );

    expect(heard.clap).toBe(0);
    expect(heard.snap).toBe(0);
    expect(heard.whistle).toBe(0);
    expect(heard.blow).toBe(0);
  });
});
