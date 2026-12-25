import { describe, expect, it, vi } from 'vitest';
import { startFresh } from './freshStart';

function memory(): Pick<Storage, 'getItem' | 'setItem'> {
  const kept = new Map<string, string>();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, value) };
}

describe('starting the page fresh', () => {
  it('reloads once, and not again while the same trouble lasts', () => {
    const reload = vi.fn();
    const storage = memory();

    expect(startFresh({ reload, storage, now: () => 1_000 })).toBe(true);
    expect(startFresh({ reload, storage, now: () => 9_000 })).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    expect(startFresh({ reload, storage, now: () => 90_000 })).toBe(true);
  });

  it('never loops where nothing can be remembered', () => {
    const reload = vi.fn();
    const storage = {
      getItem: () => { throw new Error('refused'); },
      setItem: () => undefined,
    };

    expect(startFresh({ reload, storage })).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});
