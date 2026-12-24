import { describe, expect, it, vi } from 'vitest';
import { MicrophoneTurns } from './MicrophoneTurns';

function room() {
  let open = false;
  let arrive: () => void = () => undefined;
  return {
    get open() {
      return open;
    },
    arrive: () => arrive(),
    start: vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          arrive = () => {
            open = true;
            resolve(true);
          };
        }),
    ),
    release: vi.fn(() => {
      open = false;
    }),
  };
}

describe('one microphone for words and for noises', () => {
  it('lends it to the words on a press, and takes it back when they end', async () => {
    const mic = room();
    const turns = new MicrophoneTurns(mic);
    const first = turns.open();
    mic.arrive();
    await first;
    expect(mic.open).toBe(true);

    turns.wordsAreHeard(true, 0);
    expect(mic.open, 'the words were left without a microphone').toBe(false);

    turns.wordsAreHeard(false, 5000);
    mic.arrive();
    await Promise.resolve();
    expect(mic.open, 'the noises never got it back').toBe(true);
  });

  it('lets go again if the child pressed while it was still opening', async () => {
    const mic = room();
    const turns = new MicrophoneTurns(mic);
    const opening = turns.open();
    turns.wordsAreHeard(true, 0);
    mic.arrive();
    await opening;
    expect(mic.open).toBe(false);
  });

  it('does not take the phone’s closing tone for a whistle', () => {
    const turns = new MicrophoneTurns(room());
    turns.wordsAreHeard(true, 1000);
    turns.wordsAreHeard(false, 5000);
    expect(turns.hearsTheTone(5400)).toBe(true);
    expect(turns.hearsTheTone(6500)).toBe(false);
  });

  it('does nothing when it is told of a silence that was already there', () => {
    // The mode announces «not listening» as it opens, only to draw its button.
    const mic = room();
    new MicrophoneTurns(mic).wordsAreHeard(false, 0);
    expect(mic.start).not.toHaveBeenCalled();
  });
});
