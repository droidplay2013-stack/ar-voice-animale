import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENGINE,
  readHearingEngine,
  writeHearingEngine,
  type PreferenceStore,
} from './hearingPreference';

function memory(initial?: string): PreferenceStore & { written: string | undefined } {
  let held = initial;
  return {
    getItem: () => held ?? null,
    setItem: (_key, value) => {
      held = value;
    },
    get written() {
      return held;
    },
  };
}

describe('remembering which recogniser the adult chose', () => {
  it('starts on the browser’s own engine, which costs nothing to hand around', () => {
    // **It started on the server, which is the better experience**: silent ears
    // that let a child finish a sentence, against ears that chime before every
    // attempt and cut the sentence at the first pause. Changed on request, and
    // defensible for one reason — every sentence the server hears is charged,
    // and a link handed to anyone who asks should not bill its owner by the
    // sentence. The floor under it is the better engine rather than silence:
    // where the browser's ears cannot work at all, `createRecognizer` moves to
    // the server's by itself.
    expect(readHearingEngine(memory())).toBe('device');
    expect(DEFAULT_ENGINE).toBe('device');
  });

  it('keeps the choice across sessions', () => {
    const kept = memory();
    writeHearingEngine('device', kept);
    expect(readHearingEngine(kept)).toBe('device');
  });

  it('falls back on a stored value it does not understand', () => {
    // A hand-edited key, or a value written by an older build. Anything but the
    // two known names means «the setting was never usefully set».
    expect(readHearingEngine(memory('elevenlabs'))).toBe(DEFAULT_ENGINE);
    expect(readHearingEngine(memory(''))).toBe(DEFAULT_ENGINE);
  });

  it('survives a browser that refuses storage altogether', () => {
    // Private mode throws on `localStorage` rather than returning nothing, and
    // a settings read must never be able to stop the game starting.
    const hostile: PreferenceStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    };

    expect(readHearingEngine(hostile)).toBe(DEFAULT_ENGINE);
    expect(() => writeHearingEngine('device', hostile)).not.toThrow();
  });
});
