import { ARABIC_LETTERS } from '@/config/arabic';

/**
 * The letter the genie drew, plus three others, in no fixed order.
 *
 * Four, because that is what the quiz offers and a child who has played it
 * knows the shape of the question already. Three distractors is also as many
 * as a row of tiles fits across a phone without any of them shrinking below a
 * small finger.
 *
 * **The answer's position is shuffled**, which matters more than it sounds: a
 * child who learns the answer is always first has learned to press first, and
 * the one thing this gate exists to do is make them look at the letter.
 */
export const INTRO_CHOICES = 4;

export function letterChoices(
  letter: string,
  alphabet: readonly { readonly letter: string }[] = ARABIC_LETTERS,
  pick: () => number = Math.random,
): readonly string[] {
  const others = alphabet.map((entry) => entry.letter).filter((other) => other !== letter);
  const chosen = [letter];
  while (chosen.length < INTRO_CHOICES && others.length > 0) {
    const [taken] = others.splice(Math.floor(pick() * others.length), 1);
    if (taken) chosen.push(taken);
  }
  // Fisher-Yates over the whole thing, the answer included.
  for (let i = chosen.length - 1; i > 0; i--) {
    const j = Math.floor(pick() * (i + 1));
    [chosen[i], chosen[j]] = [chosen[j] as string, chosen[i] as string];
  }
  return chosen;
}
