import { describe, expect, it } from 'vitest';
import { pressToTalk } from './listeningPolicy';

describe('which manner of listening a recogniser calls for', () => {
  it('asks the child to press when opening the ears plays a tone', () => {
    expect(pressToTalk({ chimes: true })).toBe(true);
  });

  it('listens without being asked when opening them is silent', () => {
    expect(pressToTalk({ chimes: false })).toBe(false);
  });

  it('assumes a tone from anything that has not said otherwise', () => {
    // The safe reading. Guessing the other way spends chimes nobody asked for,
    // and a test fake or a future provider that forgets to say should not be
    // able to bring them back.
    expect(pressToTalk({})).toBe(true);
    expect(pressToTalk(undefined)).toBe(true);
  });
});
