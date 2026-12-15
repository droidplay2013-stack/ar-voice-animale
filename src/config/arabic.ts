/**
 * The Arabic letters the quiz asks about, each with a word it begins.
 *
 * Words chosen by the same three rules as the English table, and one more that
 * only Arabic needs:
 *
 *  1. **The letter must be heard at the start** of the word as a child says it.
 *  2. **The thing must be drawable as one emoji**, since the word is shown as a
 *     picture as well as spoken.
 *  3. **A five-year-old must already know the thing.** The lesson is the
 *     letter; a strange word makes it carry two lessons at once.
 *  4. **The letter is shown in its isolated form**, which is what a child is
 *     taught to recognise first — `sampleText` would otherwise join it and the
 *     shape on the table would not match the shape on the button.
 */

import type { HologramMotion } from '@/fx/GlyphHologram';

export interface ArabicLetter {
  /** The isolated form, which is what is drawn and what the child picks. */
  readonly letter: string;
  /** What the letter is called, for the guide to say. */
  readonly name: string;
  readonly word: string;
  /** The word as a picture. Rasterised exactly like every other glyph. */
  readonly emoji: string;
  /**
   * How the thing moves once the hologram shows it.
   *
   * Creatures move and objects do not: a rabbit hops, a duck waddles, a fish
   * swims, and a house stays where it is. A house that bounces is a cartoon,
   * and this mode is teaching what a house *is*.
   */
  readonly motion?: HologramMotion;
}

/** Every letter with a word. Complete, whether or not all of it is taught. */
export const ARABIC_ALPHABET: readonly ArabicLetter[] = Object.freeze([
  { letter: 'أ', name: 'ألف', word: 'أرنب', emoji: '🐰', motion: 'hop' },
  { letter: 'ب', name: 'باء', word: 'بيت', emoji: '🏠' },
  { letter: 'ت', name: 'تاء', word: 'تفاحة', emoji: '🍎', motion: 'float' },
  { letter: 'ج', name: 'جيم', word: 'جمل', emoji: '🐫' },
  { letter: 'د', name: 'دال', word: 'دبّ', emoji: '🐻' },
  // Not رمّان. There is no pomegranate in Unicode, so it was borrowing the
  // apple — and تاء already has the apple, so two of the ten taught letters
  // showed the child the same picture. A mode whose whole claim is "this letter
  // begins this thing" cannot show the wrong thing.
  { letter: 'ر', name: 'راء', word: 'روبوت', emoji: '🤖', motion: 'hop' },
  { letter: 'س', name: 'سين', word: 'سمكة', emoji: '🐟', motion: 'swim' },
  { letter: 'ش', name: 'شين', word: 'شمس', emoji: '☀️', motion: 'float' },
  { letter: 'ق', name: 'قاف', word: 'قمر', emoji: '🌙', motion: 'float' },
  { letter: 'ك', name: 'كاف', word: 'كلب', emoji: '🐶', motion: 'hop' },
  { letter: 'ل', name: 'لام', word: 'ليمون', emoji: '🍋' },
  { letter: 'م', name: 'ميم', word: 'موز', emoji: '🍌' },
  { letter: 'ن', name: 'نون', word: 'نجمة', emoji: '⭐', motion: 'float' },
  { letter: 'و', name: 'واو', word: 'وردة', emoji: '🌸' },
  { letter: 'ي', name: 'ياء', word: 'يد', emoji: '✋' },
]);

/**
 * How many the quiz teaches.
 *
 * Ten, for the same reason the English quiz teaches ten: a short set met
 * several times in a sitting beats a long set met once each. These ten are the
 * ones whose words a child pictures most easily — أرنب, بيت, تفاحة — rather
 * than the first ten of the alphabet, because Arabic's opening run includes
 * letters whose everyday words are harder to draw.
 */
const TAUGHT = 10;

/** What the quiz asks about. */
export const ARABIC_LETTERS: readonly ArabicLetter[] = Object.freeze(
  ARABIC_ALPHABET.slice(0, TAUGHT),
);

export function getArabicLetter(letter: string): ArabicLetter | undefined {
  return ARABIC_ALPHABET.find((entry) => entry.letter === letter);
}
