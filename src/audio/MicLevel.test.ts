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
  play: (shape: 'clap' | 'click', peak: number) => void;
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
  let crack: { peak: number; millis: number; hz?: number } | undefined;

  // How many nodes are still wired into the context. The real fault this
  // counts was invisible for weeks: a capture node created inline, never held
  // and never disconnected, left in a *running* context by a method whose
  // whole job is handing the microphone back.
  let connected = 0;

  /** What the microphone has recorded so far, for the analyser with the memory. */
  let ribbon = new Float32Array(8192);
  const record = (seconds: number): void => {
    const fresh = new Float32Array(Math.round(seconds * 44100));
    const wasCrack = crack;
    analyser.getFloatTimeDomainData(fresh);
    // A strike is made once. The rest of the frame, and the frames after, are not it.
    if (wasCrack) crack = undefined;
    const next = new Float32Array(ribbon.length);
    next.set(ribbon.subarray(fresh.length));
    next.set(fresh, ribbon.length - fresh.length);
    ribbon = next;
  };
  const memory = {
    fftSize: 8192,
    disconnect() {},
    getFloatTimeDomainData: (target: Float32Array) => target.set(ribbon),
  };
  let analysers = 0;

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
          target[i] =
            i >= loud
              ? 0
              : crack.hz
                ? crack.peak * Math.sin((2 * Math.PI * crack.hz * i) / 44100)
                : (rand() * 2 - 1) * crack.peak;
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
    get currentTime() {
      return clock / 1000;
    }
    createAnalyser() {
      // The first of each pair is the short one; the second is the memory.
      return analysers++ % 2 === 0 ? analyser : memory;
    }
    createMediaStreamSource() {
      // Counted once a node, however many analysers it feeds.
      let wired = false;
      return {
        connect: () => {
          if (!wired) connected += 1;
          wired = true;
        },
        disconnect: () => {
          if (wired) connected -= 1;
          wired = false;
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
    /** A strike with a pitch to it: two palms sit low, a tongue sits high. */
    play: (shape: 'clap' | 'click', peak: number): void =>
      void (crack = { peak, millis: 6, hz: shape === 'clap' ? 1500 : 5000 }),
    stopped: () => stopped,
    contexts: () => built,
    connected: () => connected,
    tick: () => {
      record(1 / 60);
      clock += 1000 / 60;
    },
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
 * Strikes `times` times, `gap` seconds apart, and counts what was answered.
 *
 * `clap` is a thump with a body; `click` is as bright as a tongue. Read for a
 * second afterwards, because a lone click waits to see whether it has a partner.
 */
function strike(
  mic: MicLevel,
  rig: { play: (shape: 'clap' | 'click', peak: number) => void; tick: () => void },
  shape: 'clap' | 'click',
  peak: number,
  times = 1,
  gap = 0.25,
) {
  const heard = { clap: 0, tongue: 0 };
  const read = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      rig.tick();
      const frame = mic.read();
      if (frame.clap) heard.clap += 1;
      if (frame.tongue) heard.tongue += 1;
    }
  };
  for (let i = 0; i < times; i++) {
    rig.play(shape, peak);
    read(gap);
  }
  read(1);
  return heard;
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
    const bang = strike(mic, rig, 'clap', 0.6);

    expect(bang).toEqual({ clap: 1, tongue: 0 });
    mic.dispose();
  });

  it('hears two quick strikes as one pair, whatever made them', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();
    hold(mic, rig, 0.01, 40);

    expect(strike(mic, rig, 'click', 0.5, 2)).toEqual({ clap: 0, tongue: 1 });
    expect(strike(mic, rig, 'clap', 0.5, 2)).toEqual({ clap: 0, tongue: 1 });
    // And one click on its own is a finger snap, which is a clap.
    expect(strike(mic, rig, 'click', 0.5)).toEqual({ clap: 1, tongue: 0 });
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
      if (frame.clap || frame.tongue) strikes += 1;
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
    claps += strike(mic, rig, 'clap', 0.6).clap;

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

  it('does not take the ring of a click for a whistle', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();
    rig.sound('whistle');
    fromQuiet(mic, rig);
    // One pure tone for a twentieth of a second, which is how a tongue rings.
    const rung = hold(mic, rig, 0.4, 3).whistle;
    rig.feed(0.002);
    expect(rung).toBeLessThan(0.02);
    expect(hold(mic, rig, 0.4, 40).whistle).toBeGreaterThan(0.9);
    mic.dispose();
  });

  it('does not grow the letter for the ring of a snap', async () => {
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();
    rig.sound('voice');
    fromQuiet(mic, rig);
    expect(hold(mic, rig, 0.4, 2).level).toBeLessThan(0.02);
    expect(hold(mic, rig, 0.4, 40).level).toBeGreaterThan(0.8);
    mic.dispose();
  });

  it('answers a little air a little, and a harder blow with more', async () => {
    // «النفخ حساس جدا يتفعل باقل هواء»: twice the room was enough, and any
    // breath that counted at all counted as a gale.
    const strengthOf = async (loudness: number): Promise<number> => {
      const rig = installMicrophone();
      const mic = new MicLevel(silent());
      await mic.start();
      rig.sound('wind');
      fromQuiet(mic, rig);
      const heard = hold(mic, rig, loudness, 50).blow;
      mic.dispose();
      return heard;
    };

    expect(await strengthOf(0.005)).toBeLessThan(0.02);
    expect(await strengthOf(0.01)).toBeLessThan(0.6);
    const gentle = await strengthOf(0.03);
    expect(gentle).toBeGreaterThan(0.35);
    expect(gentle).toBeLessThan(0.9);
    expect(await strengthOf(0.2)).toBeGreaterThan(0.9);
  });

  it('hears a fainter blow and a fainter clap when an adult turns it up', async () => {
    // «سلايد يتحكم في درجة حساسية المؤثرات … حسب الضوضاء واللاعب»
    const heardAt = async (keenness: number) => {
      const rig = installMicrophone();
      const mic = new MicLevel(silent());
      await mic.start();
      mic.listenHarder(keenness);
      rig.sound('wind');
      fromQuiet(mic, rig);
      const { clap } = strike(mic, rig, 'click', 0.013);
      const blow = hold(mic, rig, 0.0052, 40).blow;
      mic.dispose();
      return { clap, blow };
    };
    const usual = await heardAt(0);
    const keen = await heardAt(1);
    expect(usual.clap).toBe(0);
    expect(keen.clap).toBe(1);
    expect(keen.blow).toBeGreaterThan(usual.blow + 0.15);
  });

  it('hears an ordinary blow over a fan', async () => {
    // «النفخ اصبح لا يستجيب الا نادرا»: at eight times the room, this was silence.
    const rig = installMicrophone();
    const mic = new MicLevel(silent());
    await mic.start();
    rig.sound('wind');
    hold(mic, rig, 0.012, 60);
    expect(hold(mic, rig, 0.09, 50).blow).toBeGreaterThan(0.35);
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
      const bang = strike(mic, rig, 'clap', 0.08 * scale).clap === 1;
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
