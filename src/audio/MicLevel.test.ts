import { afterEach, describe, expect, it, vi } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { MicLevel } from './MicLevel';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** Noise that is the same every run, so a failure is a fault and not a seed. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A microphone the test speaks into.
 *
 * Everything below the `AnalyserNode` is faked, because none of it is what is
 * being tested: the question is whether a stream of samples becomes a loudness
 * and a clap, and that is arithmetic.
 */
function installMicrophone(): {
  feed: (amplitude: number) => void;
  crack: (peak: number, millis: number) => void;
  stopped: () => number;
  tick: () => void;
  sound: (kind: 'voice' | 'wind' | 'snap' | 'whistle') => void;
  contexts: () => number;
  connected: () => number;
} {
  let amplitude = 0;
  let stopped = 0;
  // The clock the smoothing runs on. Synchronous reads all happen in the same
  // millisecond of real time, so without this every delta is the floor value
  // and nothing ever finishes rising — the code would look broken when it is
  // the test standing still.
  let clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);

  // Which spectrum to hand back: a voice is peaky and mid, wind is flat and low.
  let shape: 'voice' | 'wind' | 'snap' | 'whistle' = 'voice';

  /**
   * A crack that fills only part of the window, which is what a strike is.
   *
   * **The fixture could not express one.** Every waveform below is normalised
   * to fill the whole buffer at the requested RMS, so «a snap» in these tests
   * was a twenty-one-millisecond burst of noise — a short hiss, not a snap. A
   * real fingertip crack lasts two or three milliseconds inside that window, so
   * its RMS is a fifth of its peak, and a rule that reads the RMS sees a fifth
   * of the sound. Nothing written against this fixture could have caught that.
   */
  let crack: { peak: number; millis: number } | undefined;

  // How many nodes are still wired into the context. The real fault this
  // counts was invisible for weeks: a capture node created inline, never held
  // and never disconnected, left in a *running* context by a method whose
  // whole job is handing the microphone back.
  let connected = 0;

  const analyser = {
    fftSize: 1024,
    frequencyBinCount: 512,
    disconnect() {
      // A no-op for the count: the analyser is a leaf, with no outputs of its
      // own, so what matters is whether the *source* was unwired from it.
    },
    getFloatTimeDomainData(target: Float32Array) {
      // **The waveform has to match the sound the test says it is making.**
      // This used to be a square wave at the Nyquist rate whatever `shape`
      // said, because the shape only ever reached the code through the
      // spectrum. It now reaches it through the waveform too — what tells a
      // voice from breath is the period in the samples — so a fixture that
      // feeds one waveform for all four sounds is a fixture that cannot catch
      // the thing being tested. Each is written at unit RMS and scaled, so the
      // RMS of what comes out is still the amplitude the test asked for and
      // the arithmetic above stays readable.
      const rand = seeded(7);
      if (crack) {
        // Loud for its few milliseconds, silent for the rest of the window.
        const loud = Math.max(1, Math.round((crack.millis / 1000) * 44100));
        for (let i = 0; i < target.length; i++) {
          target[i] = i < loud ? (rand() * 2 - 1) * crack.peak : 0;
        }
        return;
      }
      if (shape === 'whistle') {
        // One tone and nothing else: a pure 2.5 kHz sine.
        const k = (2 * Math.PI * 2500) / 44100;
        for (let i = 0; i < target.length; i++) {
          target[i] = Math.SQRT2 * amplitude * Math.sin(k * i);
        }
      } else if (shape === 'voice') {
        // A pitch and its harmonics — a period a child's voice would have.
        let power = 0;
        for (let i = 0; i < target.length; i++) {
          const t = i / 44100;
          let v = 0;
          for (let h = 1; h <= 12; h++) v += Math.sin(2 * Math.PI * 170 * h * t) / h;
          target[i] = v;
          power += v * v;
        }
        const rms = Math.sqrt(power / target.length) || 1;
        for (let i = 0; i < target.length; i++) {
          target[i] = ((target[i] as number) * amplitude) / rms;
        }
      } else {
        // Breath and a strike are both noise, which has no period at all. The
        // difference between them is length, and length is not one window.
        let power = 0;
        for (let i = 0; i < target.length; i++) {
          const v = rand() * 2 - 1;
          target[i] = v;
          power += v * v;
        }
        const rms = Math.sqrt(power / target.length) || 1;
        for (let i = 0; i < target.length; i++) {
          target[i] = ((target[i] as number) * amplitude) / rms;
        }
      }
    },
    getFloatFrequencyData(target: Float32Array) {
      // Decibels, as the real one reports. Eight bins cover the blow band at
      // this size and sample rate.
      for (let i = 0; i < target.length; i++) {
        if (shape === 'whistle') {
          // One tone and nothing either side of it.
          target[i] = Math.abs(i - 58) <= 2 ? -6 : -80;
        } else if (shape === 'snap') {
          // A crack and almost nothing underneath: no air is moved by a snap,
          // so there is no thump beneath the bright part.
          target[i] = i > 50 ? -12 : -70;
        } else if (shape === 'wind') {
          // Loud at the bottom and rolling off — turbulence does not stop at a
          // line, and a cliff edge here would be the test inventing a shape no
          // microphone produces.
          target[i] = Math.max(-75, -8 - i * 1.6);
        } else {
          // A pitch and its harmonics, in the middle of the range.
          target[i] = i > 8 && i < 90 && i % 10 === 0 ? -5 : -75;
        }
      }
    },
  };

  let built = 0;

  class FakeContext {
    readonly sampleRate = 44100;
    constructor() {
      built += 1;
    }
    createAnalyser() {
      return analyser;
    }
    createMediaStreamSource() {
      return {
        connect: () => {
          connected += 1;
        },
        disconnect: () => {
          connected -= 1;
        },
      };
    }
    resume() {
      return Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
  }

  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('navigator', {
    mediaDevices: {
      getUserMedia: () =>
        Promise.resolve({ getTracks: () => [{ stop: () => (stopped += 1) }] }),
    },
  });

  return {
    feed: (value: number) => {
      crack = undefined;
      amplitude = value;
      return value;
    },
    /** A strike of `peak` amplitude lasting `millis`, the rest of the window silent. */
    crack: (peak: number, millis: number): void => void (crack = { peak, millis }),
    stopped: () => stopped,
    contexts: () => built,
    connected: () => connected,
    tick: () => (clock += 1000 / 60),
    sound: (kind: 'voice' | 'wind' | 'snap' | 'whistle') => (shape = kind),
  };
}

/**
 * A second of quiet, which every real recording begins with.
 *
 * The noise floor is a decaying minimum, so a sound present from the very
 * first frame and never absent *is* the room, by any definition available
 * from inside. Tests that open straight into a constant tone are therefore
 * asking the impossible; a room is quiet before a child shouts in it.
 */
function fromQuiet(mic: MicLevel, rig: { feed: (v: number) => void; tick: () => void }): void {
  rig.feed(0.002);
  for (let i = 0; i < 60; i++) {
    rig.tick();
    mic.read();
  }
}

/**
 * Strikes once and waits for the answer.
 *
 * A strike is no longer answered in the frame it lands: the detector watches it
 * for seventy milliseconds to see whether it *finished*, because that, and not
 * the shape of one frame, is what tells a clap from a shouted syllable. So the
 * test has to do what a hand does — make the noise, then stop making it — and
 * read across the watch window. It returns whichever frame carried the answer,
 * and the last frame if none did.
 */
function strike(
  mic: MicLevel,
  rig: {
    feed: (v: number) => void;
    tick: () => void;
    sound: (k: 'voice' | 'wind' | 'snap' | 'whistle') => void;
  },
  kind: 'wind' | 'snap',
  amplitude: number,
  quiet = 0.01,
) {
  rig.sound(kind);
  rig.feed(amplitude);
  let answer = { ...mic.read() };
  rig.feed(quiet);
  // Eight frames at sixty a second is a hundred and thirty milliseconds, which
  // comfortably covers the window without hiding a rule that waits too long.
  for (let i = 0; i < 8; i++) {
    rig.tick();
    const frame = { ...mic.read() };
    if (frame.clap || frame.snap) return frame;
    answer = frame;
  }
  return answer;
}

/** Reads `frames` frames at one amplitude, a frame apart, and returns the last. */
function hold(
  mic: MicLevel,
  rig: {
    feed: (v: number) => void;
    tick: () => void;
    sound?: (k: 'voice' | 'wind' | 'snap' | 'whistle') => void;
  },
  amplitude: number,
  frames: number,
) {
  rig.feed(amplitude);
  let last = { ...mic.read() };
  for (let i = 0; i < frames; i++) {
    rig.tick();
    last = { ...mic.read() };
  }
  return last;
}

describe('MicLevel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('says nothing at all before it is opened', async () => {
    const mic = new MicLevel(silent());

    // Callers read this every frame whether or not the microphone was granted,
    // so a shut one has to answer rather than throw.
    expect(mic.read().level).toBe(0);
    expect(mic.read().clap).toBe(false);
    expect(mic.isOpen).toBe(false);
    mic.dispose();
  });

  it('refuses quietly when there is no microphone', async () => {
    vi.stubGlobal('navigator', {});
    const mic = new MicLevel(silent());

    // The two buttons carry both effects; a refusal must cost the child
    // nothing but the nicer way of doing it.
    await expect(mic.start()).resolves.toBe(false);
    expect(mic.isOpen).toBe(false);
    mic.dispose();
  });

  it('rises with a shout and falls back afterwards', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    const quiet = hold(mic, rig, 0.01, 40);
    const loud = hold(mic, rig, 0.4, 40);
    const after = hold(mic, rig, 0.01, 120);

    expect(loud.level).toBeGreaterThan(0.8);
    expect(quiet.level).toBeLessThan(0.3);
    expect(after.level).toBeLessThan(loud.level * 0.5);
    mic.dispose();
  });

  it('works the same on a quiet microphone as on a loud one', async () => {
    const settle = async (shout: number): Promise<number> => {
      const rig = installMicrophone();
      const mic = new MicLevel(silent());
      await mic.start();
      hold(mic, rig, shout * 0.05, 40);
      const level = hold(mic, rig, shout, 40).level;
      mic.dispose();
      vi.unstubAllGlobals();
      return level;
    };

    // A phone at arm's length and a phone held to the mouth differ by an order
    // of magnitude in what they report. The child's *shout* is 1 in both, which
    // is the only thing that makes this usable on an unknown device.
    expect(await settle(0.08)).toBeCloseTo(await settle(0.8), 1);
  });

  it('hears a clap', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    hold(mic, rig, 0.01, 40);
    // A clap is broadband noise, not a voice, and — the part that matters — it
    // is over almost at once. Both are fed: the noise, then the silence after.
    const bang = strike(mic, rig, 'wind', 0.6);

    expect(bang.clap).toBe(true);
    mic.dispose();
  });

  it('does not call a shout a clap', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    hold(mic, rig, 0.01, 40);
    rig.sound('voice');
    rig.feed(0.6);

    // The onset of «آآآ» is a loud moment following a quiet one, which is
    // exactly the shape of a clap by loudness alone. It is a voice, so it is
    // neither a clap nor a snap.
    //
    // **Both are counted, and that is the point of the test.** It used to count
    // claps alone, and a shout that fired a *snap* passed it — which is exactly
    // what happens when the rule that asks whether the strike finished is taken
    // out: a held «آآآ» has a bright comb above 2 kHz, so it is read as the
    // brighter of the two. A test that guards one of the pair guards neither.
    let strikes = 0;
    for (let i = 0; i < 30; i++) {
      rig.tick();
      const frame = mic.read();
      if (frame.clap || frame.snap) strikes += 1;
    }
    expect(strikes).toBe(0);
    mic.dispose();
  });

  it('does not let a clap swell the letter', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    hold(mic, rig, 0.01, 40);
    rig.sound('wind');
    rig.feed(0.7);
    let highest = 0;
    for (let i = 0; i < 12; i++) {
      rig.tick();
      highest = Math.max(highest, mic.read().level);
    }

    // The reported fault: a clap is loud, the swell knew only loudness, and so
    // every clap gave a jump *and* a lurch in size. The two effects have to
    // mean two different things or neither means anything.
    expect(highest).toBeLessThan(0.1);
    mic.dispose();
  });

  it('does not let a clap scatter the dust', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    hold(mic, rig, 0.01, 40);
    rig.sound('wind');
    rig.feed(0.7);
    let highest = 0;
    for (let i = 0; i < 6; i++) {
      rig.tick();
      highest = Math.max(highest, mic.read().blow);
    }

    // A clap and a blow are both unvoiced noise; only their length separates
    // them. A clap is over in a twentieth of a second.
    expect(highest).toBeLessThan(0.1);
    mic.dispose();
  });

  it('hears a snap that peaks as high as a clap, not twice as high', async () => {
    // **The gate reads the average, and a snap is almost all peak.**
    //
    // A strike has to beat five times the room — measured as the RMS over the
    // whole 21 ms window. A clap's thump and ring fill about half of that, so
    // its RMS is two fifths of its peak. A fingertip crack fills three
    // milliseconds of it, so its RMS is a fifth. The arithmetic that follows:
    // a snap must peak twice as loud as a clap to clear the same gate, and a
    // snap at ordinary arm's length does not. It is dropped in silence, with
    // nothing on screen to say it was heard and rejected.
    //
    // Which is «افرقع فلا يستجيب» exactly, and why claps worked all along.
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    hold(mic, rig, 0.01, 40);
    rig.sound('snap');

    // Twenty times the room at its loudest sample — a real snap at arm's
    // length, and comfortably louder than the room by any honest measure.
    rig.crack(0.2, 3);
    let heard = { ...mic.read() };
    rig.feed(0.01);
    for (let i = 0; i < 8 && !heard.clap && !heard.snap; i++) {
      rig.tick();
      heard = { ...mic.read() };
    }

    expect(heard.snap || heard.clap, 'the snap was dropped without a word').toBe(true);
    mic.dispose();
  });

  it('does not add two claps up into a breath', async () => {
    // **The loosest of the four rules, met by accident.** Breath is unvoiced,
    // not a whistle, above twice the room, for a fifth of a second — and a clap
    // passes every clause of that but the last. One clap is too short. Two are
    // not: the room estimate is a decaying minimum, so after the first clap the
    // floor is still sitting where the silence was while the clap's tail is well
    // above it, and the gap between two claps is never quiet enough to break the
    // run. So the counter carries straight from one clap into the next.
    //
    // Which is the dog's «تدحرج» scattering the dust it was supposed to roll in.
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    hold(mic, rig, 0.01, 40);
    rig.sound('wind');

    let highest = 0;
    const clap = (): void => {
      rig.feed(0.7);
      rig.tick();
      highest = Math.max(highest, mic.read().blow);
      // Its tail, which is the part that keeps the counter fed.
      for (const tail of [0.3, 0.14, 0.07, 0.03]) {
        rig.feed(tail);
        rig.tick();
        highest = Math.max(highest, mic.read().blow);
      }
    };

    clap();
    // A fifth of a second apart, as two claps are.
    for (let i = 0; i < 8; i++) {
      rig.feed(0.012);
      rig.tick();
      highest = Math.max(highest, mic.read().blow);
    }
    clap();
    for (let i = 0; i < 12; i++) {
      rig.feed(0.012);
      rig.tick();
      highest = Math.max(highest, mic.read().blow);
    }

    expect(highest, 'two claps were heard as a breath').toBeLessThan(0.3);
    mic.dispose();
  });

  it('does not hear a clap in a steadily noisy room', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    // Loud, and loud the whole time. A clap is a *change*, and a detector that
    // fired on loudness alone would have the letter hopping all through a
    // noisy classroom.
    let claps = 0;
    rig.sound('wind');
    rig.feed(0.5);
    for (let i = 0; i < 120; i++) {
      rig.tick();
      if (mic.read().clap) claps += 1;
    }

    expect(claps).toBeLessThanOrEqual(1);
    mic.dispose();
  });

  it('counts one clap once, not every frame it is still loud', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    hold(mic, rig, 0.01, 40);
    rig.sound('wind');
    rig.feed(0.6);
    let claps = 0;
    // The noise is left running, as a hand held against a microphone would
    // leave it. Nothing here goes quiet, so nothing here should be a clap at
    // all — but the frame the strike was armed on must not count twice either.
    for (let i = 0; i < 10; i++) {
      rig.tick();
      if (mic.read().clap) claps += 1;
    }
    // And the real thing: one clap, made and finished, is one clap.
    rig.feed(0.01);
    for (let i = 0; i < 20; i++) {
      rig.tick();
      mic.read();
    }
    if (strike(mic, rig, 'wind', 0.6).clap) claps += 1;

    // A single clap lasts several frames. Each one is not a new clap, and a
    // letter that hopped ten times for one clap reads as broken.
    expect(claps).toBe(1);
    mic.dispose();
  });

  it('knows a blow from a shout', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    fromQuiet(mic, rig);
    rig.sound('voice');
    const shouting = hold(mic, rig, 0.4, 40);
    rig.sound('wind');
    const blowing = hold(mic, rig, 0.4, 40);

    // Both are loud, so loudness decides nothing. A voice is periodic — a
    // pitch, which is a spiky spectrum — and a blow is turbulence: no pitch,
    // a flat spectrum, and nearly all of it low down because it is literally
    // wind hitting the capsule.
    expect(shouting.blow).toBeLessThan(0.2);
    expect(blowing.blow).toBeGreaterThan(0.8);
    mic.dispose();
  });

  it('does not call a quiet room a blow', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    rig.sound('wind');
    const still = hold(mic, rig, 0.01, 40);

    // Room tone is flat and low too. Without a loudness floor the letter
    // would sit scattered for ever in any room with a fan in it.
    expect(still.blow).toBeLessThan(0.2);
    mic.dispose();
  });

  it('lets the blow fall away when the child stops', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    rig.sound('wind');
    hold(mic, rig, 0.4, 40);
    const after = hold(mic, rig, 0.005, 60);

    // The letter has to come back. A breath that never ends is a letter the
    // child has lost.
    expect(after.blow).toBeLessThan(0.1);
    mic.dispose();
  });

  it('hands the microphone back without losing the context', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();
    const contexts = rig.contexts();

    mic.release();
    expect(mic.isOpen).toBe(false);
    expect(rig.stopped()).toBe(1);

    await mic.start();

    // The whole point of `release` rather than `stop`. Speech recognition
    // cannot share a microphone, so this has to let go while a question is
    // open for a spoken answer — and take it straight back afterwards. A new
    // audio context each time would be built with no tap in flight, start
    // suspended, and read silence for ever.
    expect(mic.isOpen).toBe(true);
    expect(rig.contexts()).toBe(contexts);
    mic.dispose();
  });

  it('reads the room again after being handed back', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();
    mic.release();
    await mic.start();

    fromQuiet(mic, rig);
    rig.sound('voice');
    const loud = hold(mic, rig, 0.4, 40);

    // Coming back has to actually work, not merely report that it did.
    expect(loud.level).toBeGreaterThan(0.8);
    mic.dispose();
  });

  it('tells a snap from a clap', async () => {
    const transient = async (kind: 'wind' | 'snap') => {
      const rig = installMicrophone();
      const mic = new MicLevel(silent());
      await mic.start();
      hold(mic, rig, 0.01, 40);
      const bang = strike(mic, rig, kind, 0.7);
      mic.dispose();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      return bang;
    };

    // Both are unvoiced transients of the same loudness and the same length.
    // Nothing but the body separates them: two palms move air, so a clap is a
    // thump with a crack over it; a snap is skin on a palm after the nail lets
    // go, and almost all of what arrives is crack.
    const clap = await transient('wind');
    expect(clap.clap).toBe(true);
    expect(clap.snap).toBe(false);

    const snap = await transient('snap');
    expect(snap.snap).toBe(true);
    expect(snap.clap).toBe(false);
  });

  it('does not drop a request that lands while one is in flight', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());

    // Two asked for at once, which is ordinary: a phase change can land while
    // the tap that opened the mode is still waiting for the device. Opening a
    // microphone takes a few hundred milliseconds on a phone, and a dropped
    // request used to mean it stayed shut for the rest of the round with
    // nothing anywhere reporting it.
    const [first, second] = await Promise.all([mic.start(), mic.start()]);

    expect(first).toBe(true);
    expect(second).toBe(true);
    expect(mic.isOpen).toBe(true);
    // One device, however many asked.
    expect(rig.contexts()).toBe(1);
    mic.dispose();
  });

  it('opens again after the request that was in flight finished', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());

    await Promise.all([mic.start(), mic.start()]);
    mic.release();
    const again = await mic.start();

    expect(again).toBe(true);
    expect(mic.isOpen).toBe(true);
    fromQuiet(mic, rig);
    rig.sound('voice');
    expect(hold(mic, rig, 0.4, 40).level).toBeGreaterThan(0.8);
    mic.dispose();
  });

  it('hears a whistle and does not call it a shout', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    fromQuiet(mic, rig);
    rig.sound('whistle');
    const held = hold(mic, rig, 0.4, 40);

    expect(held.whistle).toBeGreaterThan(0.8);
    // And it must not scatter the dust. A whistle is unvoiced and sustained,
    // which is exactly the definition of breath here — so it fired both
    // effects at once until the two were told apart.
    expect(held.blow).toBeLessThan(0.1);
    // A whistle *is* tonal, so the voicing test alone would swell the letter
    // as though the child were shouting at it. It gets its own answer.
    expect(held.level).toBeLessThan(0.2);
    mic.dispose();
  });

  it('lets the whistle fall away when it stops', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    fromQuiet(mic, rig);
    rig.sound('whistle');
    hold(mic, rig, 0.4, 40);
    const after = hold(mic, rig, 0.002, 80);

    // The letter has to come back down.
    expect(after.whistle).toBeLessThan(0.1);
    mic.dispose();
  });

  it('does not call a shout a whistle', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    fromQuiet(mic, rig);
    rig.sound('voice');
    const shouting = hold(mic, rig, 0.4, 40);

    expect(shouting.whistle).toBeLessThan(0.2);
    expect(shouting.level).toBeGreaterThan(0.8);
    mic.dispose();
  });

  it('hears a clap on a quiet microphone as well as a loud one', async () => {
    const clapped = async (scale: number): Promise<boolean> => {
      const rig = installMicrophone();
      const mic = new MicLevel(silent());
      await mic.start();
      rig.feed(0.002 * scale);
      for (let i = 0; i < 60; i++) {
        rig.tick();
        mic.read();
      }
      const bang = strike(mic, rig, 'wind', 0.08 * scale, 0.002 * scale).clap;
      mic.dispose();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      return bang;
    };

    // The same room and the same clap, recorded ten times quieter. Automatic
    // gain control is off here on purpose, so the raw numbers from two phones
    // differ by about this much — and every fixed threshold was a guess in
    // that unit. A clap that works on one device and not another is not a
    // clap detector.
    expect(await clapped(1)).toBe(true);
    expect(await clapped(0.1)).toBe(true);
  });

  it('swells the letter as far on a quiet microphone as on a loud one', async () => {
    const swell = async (scale: number): Promise<number> => {
      const rig = installMicrophone();
      const mic = new MicLevel(silent());
      await mic.start();
      rig.feed(0.002 * scale);
      for (let i = 0; i < 60; i++) {
        rig.tick();
        mic.read();
      }
      rig.sound('voice');
      const level = hold(mic, rig, 0.3 * scale, 40).level;
      mic.dispose();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      return level;
    };

    // The complaint this answers: shouting barely moved the letter. The
    // running peak already normalised the *top* of the range, but the floor it
    // measured from was a fixed number — and on a microphone reporting ten
    // times smaller, a child's whole dynamic range sat underneath it.
    expect(await swell(1)).toBeGreaterThan(0.8);
    expect(await swell(0.1)).toBeGreaterThan(0.8);
  });

  it('hears a snap on a quiet microphone too', async () => {
    const snapped = async (scale: number): Promise<boolean> => {
      const rig = installMicrophone();
      const mic = new MicLevel(silent());
      await mic.start();
      rig.feed(0.002 * scale);
      for (let i = 0; i < 60; i++) {
        rig.tick();
        mic.read();
      }
      const bang = strike(mic, rig, 'snap', 0.08 * scale, 0.002 * scale).snap;
      mic.dispose();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      return bang;
    };

    expect(await snapped(1)).toBe(true);
    expect(await snapped(0.1)).toBe(true);
  });

  it('takes the capture node out of the graph when it hands the device back', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();
    expect(rig.connected()).toBe(1);

    mic.release();

    // **The bug this exists for.** The tracks were stopped and the node was
    // left connected to a running context, so the input route never actually
    // closed — and the recogniser that `release` exists to make way for went on
    // getting nothing. From the phone it looked like a microphone that heard
    // claps perfectly and never heard a word, with a tone on every attempt.
    expect(rig.connected()).toBe(0);
    expect(rig.stopped()).toBe(1);
    mic.dispose();
  });

  it('does not pile up capture nodes across a quiz full of questions', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());

    // Ten questions' worth of handovers. The graph has to end where it began.
    for (let question = 0; question < 10; question++) {
      await mic.start();
      mic.release();
    }

    expect(rig.connected()).toBe(0);
    expect(rig.stopped()).toBe(10);
    // One context for the whole session, as the comment in `open` promises.
    expect(rig.contexts()).toBe(1);
    mic.dispose();
  });

  it('lets the microphone go when it is stopped', async () => {
    const { stopped } = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();

    mic.stop();

    // A recording light left on after the game stopped listening is the one
    // failure here that a parent will rightly never forgive.
    expect(stopped()).toBe(1);
    expect(mic.isOpen).toBe(false);
    expect(mic.read().level).toBe(0);
    mic.dispose();
  });
});
