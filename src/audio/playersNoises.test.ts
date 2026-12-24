import { describe, expect, it } from 'vitest';
import type { RoomSound } from './MicLevel';
import { SPEAKER_TAIL_MS } from './ownVoice';
import { HeldSound, PlayersNoises, SETTLE_MS } from './playersNoises';

const everything: RoomSound = { level: 1, clap: true, tongue: true, blow: 1, whistle: 1 };
const nothing: RoomSound = { level: 0, clap: false, tongue: false, blow: 0, whistle: 0 };

describe('only what the player did', () => {
  it('hears nothing while the genie praises the child, nor in his echo', () => {
    // «عندما احزر الحرف اجد كان المؤثرات تتفعل كلها لوهلة».
    const ears = new PlayersNoises();
    ears.hear(everything, false, 0);
    expect(ears.hear(everything, true, 5000)).toEqual(nothing);
    expect(ears.hear(everything, false, 5000 + SPEAKER_TAIL_MS - 1)).toEqual(nothing);
    expect(ears.hear(everything, false, 5000 + SPEAKER_TAIL_MS)).toEqual(everything);
  });

  it('does not believe a microphone that has only just opened, each time it opens', () => {
    const ears = new PlayersNoises();
    for (const opened of [0, 10_000]) {
      expect(ears.hear(everything, false, opened)).toEqual(nothing);
      expect(ears.hear(everything, false, opened + SETTLE_MS - 1)).toEqual(nothing);
      expect(ears.hear(everything, false, opened + SETTLE_MS)).toEqual(everything);
      ears.hear(undefined, false, opened + 5000);
    }
  });
});

describe('a held sound', () => {
  it('leaves the button alone while the room is quiet', () => {
    const sent: number[] = [];
    const held = new HeldSound((strength) => sent.push(strength));
    for (let i = 0; i < 10; i++) held.now(0);
    expect(sent).toEqual([]);
  });

  it('says once that it has ended', () => {
    const sent: number[] = [];
    const held = new HeldSound((strength) => sent.push(strength));
    for (const strength of [0.6, 0.3, 0.01, 0.004, 0]) held.now(strength);
    expect(sent).toEqual([0.6, 0.3, 0]);
  });
});
