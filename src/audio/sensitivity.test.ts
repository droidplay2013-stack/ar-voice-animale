import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SENSITIVITY,
  emptySound,
  gate,
  keenness,
  readSensitivity,
  writeSensitivity,
} from './sensitivity';
import type { RoomSound } from './MicLevel';

const room = (level: number, extra: Partial<RoomSound> = {}): RoomSound => ({
  level,
  clap: false,
  tongue: false,
  blow: 0,
  whistle: 0,
  ...extra,
});

/**
 * The adult's noise floor, which is the only one that moves while playing.
 *
 * The reported fault is specific: in a room with a fan or a television the
 * letter creeps up and stays up, because steady noise reads as a child holding
 * a long quiet note. A gain control would not fix it — it scales the fan and
 * the child together. A floor does.
 */
describe('the sensitivity gate', () => {
  const into = emptySound();

  it('silences everything when it is muted', () => {
    const loud = room(1, { clap: true, tongue: true, blow: 1, whistle: 1 });
    const heard = gate(loud, 0, into);

    expect(heard.level).toBe(0);
    expect(heard.clap).toBe(false);
    expect(heard.tongue).toBe(false);
    expect(heard.blow).toBe(0);
    expect(heard.whistle).toBe(0);
  });

  it('passes a wide-open room through untouched', () => {
    const sound = room(0.4, { whistle: 0.4, clap: true });
    const heard = gate(sound, DEFAULT_SENSITIVITY, into);

    expect(heard.level).toBeCloseTo(0.4, 5);
    expect(heard.whistle).toBeCloseTo(0.4, 5);
    expect(heard.clap).toBe(true);
  });

  it('holds a steady hum at nothing once it is turned down for one', () => {
    // A fan at a fifth of the child's loudest: the whole complaint,
    // «يستمر بالتضخم كان هنالك ضوضاء». Silencing it is what the dial is *for*,
    // and not what the default does — only the adult in the room can see
    // whether there is a fan in it.
    const hum = room(0.2, { blow: 0.2 });
    const heard = gate(hum, 0.2, into);

    expect(heard.level).toBe(0);
    expect(heard.blow).toBe(0);
  });

  it('leaves an ordinary room alone at the default', () => {
    // **The regression this default exists to avoid.** At 0.6 the gate asked
    // for a quarter of full scale before it heard anything, which an ordinary
    // room never reaches — so the quiz's loudness meter sat flat and the
    // microphone looked dead. A default that makes the microphone look broken
    // is worse than the noisy room it guards against: a parent can see the
    // first and cannot diagnose it.
    const ordinary = room(0.2, { blow: 0.2 });
    const heard = gate(ordinary, DEFAULT_SENSITIVITY, into);

    expect(heard.level).toBeGreaterThan(0);
    // And a child's own voice is barely touched by it.
    expect(gate(room(0.7), DEFAULT_SENSITIVITY, into).level).toBeGreaterThan(0.6);
  });

  it('still lets a child who means it reach the top of the range', () => {
    // A floor must not become a ceiling. The point of a gate over a gain: the
    // full size is still reachable, it just has to be asked for.
    expect(gate(room(1), DEFAULT_SENSITIVITY, into).level).toBeCloseTo(1, 5);
    expect(gate(room(1), 0.1, into).level).toBeCloseTo(1, 5);
  });

  it('refuses a hit that did not clear the floor', () => {
    // A door closing in another room is a clap by every shape test there is.
    // What separates it from a child's hands is that the room was quiet — so
    // this is the gate as an adult who has met that door sets it.
    const distant = room(0.1, { clap: true, tongue: true });
    const heard = gate(distant, 0.25, into);

    expect(heard.clap).toBe(false);
    expect(heard.tongue).toBe(false);
  });

  it('lets a hit through once the room is loud enough for it', () => {
    const near = room(0.8, { clap: true });
    expect(gate(near, DEFAULT_SENSITIVITY, into).clap).toBe(true);
  });

  it('does not switch claps, whistles and breath off when it is turned down a little', () => {
    // None of the three is a voice, so `level` stays at zero through all of
    // them — and it was `level` they were judged by. One notch below full and
    // the child could clap for ever.
    const clap = room(0, { clap: true, force: 0.5, loud: 0.9 });
    expect(gate(clap, 0.4, into).clap).toBe(true);
    const breath = room(0, { blow: 1, loud: 0.6 });
    expect(gate(breath, 0.4, into).blow).toBeGreaterThan(0.5);
    // Turned well down, a faint knock-about strike is what it is there to stop.
    expect(gate(room(0, { clap: true, force: 0.1, loud: 0.9 }), 0.25, into).clap).toBe(false);
  });

  it('listens harder only above the middle, and gates only below it', () => {
    expect(DEFAULT_SENSITIVITY).toBe(0.5);
    expect([0, 0.3, 0.5].map(keenness)).toEqual([0, 0, 0]);
    expect(keenness(0.75)).toBeCloseTo(0.5, 5);
    expect(keenness(1)).toBe(1);
    expect(gate(room(0.2), 1, into).level).toBeCloseTo(0.2, 5);
  });

  it('demands more as the setting goes down', () => {
    const sound = room(0.35);
    const deaf = gate(sound, 0.1, into).level;
    const keen = gate(sound, 0.45, into).level;

    expect(keen).toBeGreaterThan(deaf);
  });
});

describe('remembering the sensitivity', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('starts in the middle, where nothing is changed until it is asked to', () => {
    // **Twice a default that rescaled the readings broke the game it was meant
    // to help.** The middle is the identity too, with room on both sides of it.
    expect(readSensitivity()).toBe(DEFAULT_SENSITIVITY);
    expect(DEFAULT_SENSITIVITY).toBe(0.5);
  });

  it('is the identity transform at the default, field for field', () => {
    // Not merely "roughly unchanged": the same numbers, so nothing that was
    // tuned against the raw reading has to be tuned again.
    const target = emptySound();
    const loud = room(0.42, { blow: 0.33, whistle: 0.77, clap: true, tongue: true });
    const heard = gate(loud, DEFAULT_SENSITIVITY, target);

    expect(heard.level).toBeCloseTo(0.42, 10);
    expect(heard.blow).toBeCloseTo(0.33, 10);
    expect(heard.whistle).toBeCloseTo(0.77, 10);
    expect(heard.clap).toBe(true);
    expect(heard.tongue).toBe(true);

    // Including the quietest sound the FFT reports at all, which earlier
    // defaults erased.
    const faint = room(0.02, { blow: 0.02 });
    expect(gate(faint, DEFAULT_SENSITIVITY, target).level).toBeCloseTo(0.02, 10);
    expect(gate(faint, DEFAULT_SENSITIVITY, target).blow).toBeCloseTo(0.02, 10);
  });

  it('keeps what it is given, and clamps what it cannot', () => {
    writeSensitivity(0.25);
    expect(readSensitivity()).toBeCloseTo(0.25, 5);

    writeSensitivity(4);
    expect(readSensitivity()).toBe(1);
    writeSensitivity(-2);
    expect(readSensitivity()).toBe(0);
  });

  it('falls back when the stored value is nonsense', () => {
    localStorage.setItem('ar-voice-animals:mic-sensitivity', 'لا شيء');
    expect(readSensitivity()).toBe(DEFAULT_SENSITIVITY);
  });

  it('survives a storage that refuses to answer', () => {
    const real = Storage.prototype.getItem;
    Storage.prototype.getItem = function refuse(): never {
      throw new Error('no');
    };
    try {
      expect(readSensitivity()).toBe(DEFAULT_SENSITIVITY);
    } finally {
      Storage.prototype.getItem = real;
    }
  });
});
