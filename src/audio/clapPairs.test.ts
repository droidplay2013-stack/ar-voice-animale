import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countClaps, DOUBLE_CLAP_MS } from './clapPairs';

function rig(wait = DOUBLE_CLAP_MS) {
  const said: string[] = [];
  const counter = countClaps({
    single: () => said.push('single'),
    double: () => said.push('double'),
    wait,
  });
  return { said, counter };
}

describe('one clap or two', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('says nothing at all while a second clap could still arrive', () => {
    // The whole point. A sit that happens the instant the first clap lands
    // puts the dog on its haunches at the start of every roll-over.
    const { said, counter } = rig();
    counter.clap();

    vi.advanceTimersByTime(DOUBLE_CLAP_MS - 1);
    expect(said).toEqual([]);
  });

  it('calls a lone clap a single once the wait is over', () => {
    const { said, counter } = rig();
    counter.clap();

    vi.advanceTimersByTime(DOUBLE_CLAP_MS);
    expect(said).toEqual(['single']);
  });

  it('calls two claps a double, and never also a single', () => {
    const { said, counter } = rig();
    counter.clap();
    vi.advanceTimersByTime(200);
    counter.clap();

    expect(said).toEqual(['double']);
    // The first clap's pending single must be gone, not merely beaten to it.
    vi.advanceTimersByTime(DOUBLE_CLAP_MS * 2);
    expect(said).toEqual(['double']);
  });

  it('counts two slow claps as two singles, not a double', () => {
    // A child clapping along to something is not asking for a roll every
    // second clap.
    const { said, counter } = rig();
    counter.clap();
    vi.advanceTimersByTime(DOUBLE_CLAP_MS + 10);
    counter.clap();
    vi.advanceTimersByTime(DOUBLE_CLAP_MS);

    expect(said).toEqual(['single', 'single']);
  });

  it('counts three quick claps as one double and then a single', () => {
    // Not a double and a half: the pair closes, and the third starts over.
    const { said, counter } = rig();
    counter.clap();
    vi.advanceTimersByTime(120);
    counter.clap();
    vi.advanceTimersByTime(120);
    counter.clap();
    vi.advanceTimersByTime(DOUBLE_CLAP_MS);

    expect(said).toEqual(['double', 'single']);
  });

  it('forgets a waiting clap when it is cancelled', () => {
    // The mode ends; the dog of the next session must not sit down because of
    // a clap heard in the last one.
    const { said, counter } = rig();
    counter.clap();
    counter.cancel();

    vi.advanceTimersByTime(DOUBLE_CLAP_MS * 2);
    expect(said).toEqual([]);
  });

  it('waits long enough for a real pair and not much longer', () => {
    // A child's two claps are about 300 ms apart.
    expect(DOUBLE_CLAP_MS).toBeGreaterThan(320);
    expect(DOUBLE_CLAP_MS).toBeLessThan(600);
  });
});
