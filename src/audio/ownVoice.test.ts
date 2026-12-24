import { describe, expect, it } from 'vitest';
import { OwnVoice, SPEAKER_TAIL_MS } from './ownVoice';

describe('the phone hearing itself', () => {
  it('masks a sound that arrives just after the recording ended', () => {
    const own = new OwnVoice();
    expect(own.masks(true, 1000)).toBe(true);
    // The recording is over; its last bark is still on its way to the microphone.
    expect(own.masks(false, 1000 + 250)).toBe(true);
    expect(own.masks(false, 1000 + SPEAKER_TAIL_MS)).toBe(false);
  });

  it('is not in the way when nothing has been said', () => {
    expect(new OwnVoice().masks(false, 5)).toBe(false);
  });

  it('counts from the end of the sound, not from its start', () => {
    const own = new OwnVoice();
    for (let now = 0; now <= 3000; now += 16) own.masks(true, now);
    expect(own.masks(false, 3000 + SPEAKER_TAIL_MS / 2)).toBe(true);
  });
});
