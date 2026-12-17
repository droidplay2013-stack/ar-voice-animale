import { describe, expect, it } from 'vitest';
import { effectsOwnMicrophone } from './roomTurn';

/**
 * The microphone handover, phase by phase.
 *
 * Both kinds of mistake here are silent. A phase left off the list costs the
 * effects — the studio's were, and for its whole life that mode's clap,
 * whistle and breath did nothing. A phase wrongly on it costs every spoken
 * answer in that phase, because Android hands a second caller a stream that is
 * simply quiet. Neither raises an error anywhere.
 */
describe('whose turn the microphone is', () => {
  it('gives it to the effects once the quiz has a letter to cheer at', () => {
    expect(effectsOwnMicrophone('correct')).toBe(true);
    expect(effectsOwnMicrophone('word')).toBe(true);
    expect(effectsOwnMicrophone('ready')).toBe(true);
  });

  it('gives it to the effects once the genie has a shape to play with', () => {
    // The reason this file exists. These two were missing from the list, so
    // the studio released the device on every phase and never took it back.
    expect(effectsOwnMicrophone('drawing')).toBe(true);
    // The shape is on the table: this is the phase the clap, the whistle and
    // the breath are actually *for*, and the one most easily left out, since
    // it was carved off `drawing` after the list was written.
    expect(effectsOwnMicrophone('holding')).toBe(true);
    expect(effectsOwnMicrophone('admiring')).toBe(true);
  });

  it('leaves it to recognition while a question stands', () => {
    // The genie asking «ماذا نرسم؟» and waiting is the one moment the child is
    // expected to speak. Taking the device here is taking the mode.
    expect(effectsOwnMicrophone('waiting')).toBe(false);
    expect(effectsOwnMicrophone('greeting')).toBe(false);
    expect(effectsOwnMicrophone('asking')).toBe(false);
  });

  it('leaves it to recognition for a phase it has never heard of', () => {
    // A mode added later gets the safe half by default: being spoken to
    // matters more than hearing a clap, and silence from the effects is
    // visible where a swallowed answer is not.
    expect(effectsOwnMicrophone('some-new-phase')).toBe(false);
  });
});
