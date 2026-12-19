import { describe, expect, it } from 'vitest';
import { ARABIC_LETTERS } from '@/config/arabic';
import { INTRO_CHOICES, letterChoices } from './letterChoices';

/** A pick that walks a fixed list, so a shuffle can be read rather than guessed. */
function scripted(values: readonly number[]): () => number {
  let next = 0;
  return () => values[next++ % values.length] ?? 0;
}

describe('the letters offered in the introduction', () => {
  it('always offers the letter the genie drew', () => {
    // The whole gate hangs on this. A row that can leave the answer out is a
    // question with no right answer, and a child who presses every tile and is
    // told «no» four times has been taught that the game is broken.
    for (const entry of ARABIC_LETTERS) {
      expect(letterChoices(entry.letter)).toContain(entry.letter);
    }
  });

  it('offers four, with no letter twice', () => {
    const choices = letterChoices('ك');
    expect(choices).toHaveLength(INTRO_CHOICES);
    expect(new Set(choices).size).toBe(INTRO_CHOICES);
  });

  it('does not always put the answer in the same place', () => {
    // A child who learns the answer is always first has learned to press first,
    // and the one thing this gate exists to do is make them look at the letter.
    const places = new Set<number>();
    for (let seed = 0; seed < 40; seed++) {
      const choices = letterChoices('ك', ARABIC_LETTERS, scripted([seed / 40, 0.7, 0.2, 0.9]));
      places.add(choices.indexOf('ك'));
    }
    expect(places.size).toBeGreaterThan(1);
  });

  it('still answers when the alphabet is smaller than the row', () => {
    // Not hypothetical: the quiz teaches a slice of the alphabet, and a future
    // mode could hand this a slice of three. Fewer tiles is a smaller question,
    // not a crash or a row padded with the answer repeated.
    const choices = letterChoices('ك', [{ letter: 'ك' }, { letter: 'ب' }]);
    expect(choices).toHaveLength(2);
    expect(new Set(choices).size).toBe(2);
    expect(choices).toContain('ك');
  });
});
