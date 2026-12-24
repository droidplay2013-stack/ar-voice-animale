import { describe, expect, it } from 'vitest';
import {
  clampSceneScale,
  DEFAULT_SCENE_SCALE,
  MAX_SCENE_SCALE,
  MIN_SCENE_SCALE,
  readSceneScale,
  writeSceneScale,
} from './sceneScale';

/** A storage that answers, for the ordinary path. */
function memory(initial?: string): Storage & { written: string[] } {
  const held = new Map<string, string>();
  if (initial !== undefined) held.set('ar-voice-animals:scene-scale', initial);
  const written: string[] = [];
  return {
    written,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => {
      held.set(key, value);
      written.push(value);
    },
    removeItem: (key: string) => void held.delete(key),
    clear: () => held.clear(),
    key: () => null,
    length: 0,
  } as unknown as Storage & { written: string[] };
}

describe('how big the whole scene stands', () => {
  it('opens a fresh install at the size it was designed to be', () => {
    // **The trap this exists to avoid.** `Number(null)` is 0, and 0 clamps to
    // the minimum — so reading a setting that was never written would have
    // opened every first session on a scene a fifth of its size, and the
    // reporter would have described it as the game being broken rather than as
    // a setting being wrong.
    expect(readSceneScale(memory())).toBe(DEFAULT_SCENE_SCALE);
    expect(readSceneScale(memory(''))).toBe(DEFAULT_SCENE_SCALE);
    expect(readSceneScale(undefined)).toBeGreaterThan(0);
  });

  it('keeps a size that was written', () => {
    const store = memory();
    writeSceneScale(1.8, store);

    expect(readSceneScale(store)).toBeCloseTo(1.8);
  });

  it('keeps the dog’s size and the letters’ size apart', () => {
    // One shared number carried the small desk dog into the letter quiz.
    const kept = new Map<string, string>();
    const store = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    };
    writeSceneScale(0.5, store, 'dog');
    expect(readSceneScale(store, 'dog')).toBe(0.5);
    expect(readSceneScale(store, 'letters')).toBe(1);
  });

  it('refuses a size there is nothing to see at', () => {
    // A seven-centimetre genie at a fifth is a speck under the resolution the
    // dust is drawn at; at four times it is taller than the gap between a
    // child's eyes and their own table. Past either end a pinch would be
    // scrolling the scene into invisibility.
    expect(clampSceneScale(0.01)).toBe(MIN_SCENE_SCALE);
    expect(clampSceneScale(99)).toBe(MAX_SCENE_SCALE);
    expect(clampSceneScale(Number.NaN)).toBe(DEFAULT_SCENE_SCALE);
  });

  it('does not trust a stored value either', () => {
    // The key is in a store anybody can edit, and a bad number there would
    // reach the stage on the next launch with nothing between.
    expect(readSceneScale(memory('900'))).toBe(MAX_SCENE_SCALE);
    expect(readSceneScale(memory('not a number'))).toBe(DEFAULT_SCENE_SCALE);
  });

  it('survives a storage that refuses', () => {
    const refusing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    } as unknown as Storage;

    expect(readSceneScale(refusing)).toBe(DEFAULT_SCENE_SCALE);
    expect(() => writeSceneScale(2, refusing)).not.toThrow();
  });
});
