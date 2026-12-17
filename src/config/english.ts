import type { HologramMotion } from '@/fx/GlyphHologram';

/**
 * The English alphabet, and one word for each letter.
 *
 * Words chosen by three rules, in this order:
 *
 *  1. **The letter must be heard at the start.** "Apple" works; "Aeroplane"
 *     does not, because a child sounding it out hears "air". This is why some
 *     obvious words are missing.
 *  2. **The thing must be drawable as one emoji**, since the word is shown as a
 *     picture as well as spelled. A word a child cannot picture teaches the
 *     spelling of a sound and nothing else.
 *  3. **A five-year-old should already know the thing** in their own language.
 *     The mode teaches the *letter*, and a strange word makes the letter carry
 *     the weight of two lessons at once.
 *
 * Q and X are the hard ones. "Queen" and "Fox" are the least bad: a queen is a
 * picture a child knows, and X genuinely does not start common words, so it is
 * taught where children actually meet it — at the end.
 */

export interface EnglishLetter {
  /** The capital, which is what is drawn and what the child picks. */
  readonly letter: string;
  /** How the letter is *called*, for the guide to say aloud. */
  readonly name: string;
  readonly word: string;
  /** The word as a picture. Rasterised exactly like every other glyph. */
  readonly emoji: string;
  /** What the word means, so the mode teaches rather than drills. */
  readonly arabic: string;
  /** How the thing moves once the hologram shows it. Objects stay still. */
  readonly motion?: HologramMotion;
  /**
   * What the child saying this letter actually comes back as.
   *
   * Both scripts, because the answer can arrive in either. This mode listens
   * in **English**, since a child naming an English letter is saying an
   * English word — an Arabic engine transliterating "jay" is guessing, and it
   * guessed wrong often enough that J and B could not be answered aloud at
   * all. But the Arabic spellings stay: a phone whose recogniser falls back to
   * the system language still produces them, and a wrong entry here costs
   * nothing while a missing one costs the whole letter.
   */
  readonly heard?: readonly string[];
}

/** Every letter, with its word. Complete, whether or not all of it is taught. */
export const ENGLISH_ALPHABET: readonly EnglishLetter[] = Object.freeze([
  { letter: 'A', name: 'ay', word: 'Apple', emoji: '🍎', arabic: 'تفاحة', heard: ['ايه', 'ay', 'eh'], motion: 'float' },
  { letter: 'B', name: 'bee', word: 'Ball', emoji: '⚽', arabic: 'كرة', heard: ['بي', 'bee', 'be', 'b'], motion: 'float' },
  { letter: 'C', name: 'see', word: 'Cat', emoji: '🐱', arabic: 'قطة', heard: ['سي', 'see', 'sea', 'c'], motion: 'hop' },
  { letter: 'D', name: 'dee', word: 'Dog', emoji: '🐶', arabic: 'كلب', heard: ['دي', 'dee', 'd'], motion: 'hop' },
  { letter: 'E', name: 'ee', word: 'Egg', emoji: '🥚', arabic: 'بيضة', heard: ['اي', 'ايي', 'ee', 'e'] },
  { letter: 'F', name: 'ef', word: 'Fish', emoji: '🐟', arabic: 'سمكة', heard: ['اف', 'إف', 'ef', 'eff', 'f'], motion: 'swim' },
  { letter: 'G', name: 'jee', word: 'Grapes', emoji: '🍇', arabic: 'عنب', heard: ['جي', 'gee', 'jee', 'g'], motion: 'float' },
  { letter: 'H', name: 'aitch', word: 'House', emoji: '🏠', arabic: 'بيت', heard: ['اتش', 'إتش', 'aitch', 'h'] },
  { letter: 'I', name: 'eye', word: 'Ice', emoji: '🧊', arabic: 'ثلج', heard: ['اي', 'آي', 'eye', 'i'] },
  { letter: 'J', name: 'jay', word: 'Juice', emoji: '🧃', arabic: 'عصير', heard: ['جاي', 'جيه', 'jay', 'jai', 'j'] },
  { letter: 'K', name: 'kay', word: 'Key', emoji: '🔑', arabic: 'مفتاح' },
  { letter: 'L', name: 'el', word: 'Lion', emoji: '🦁', arabic: 'أسد', motion: 'hop' },
  { letter: 'M', name: 'em', word: 'Moon', emoji: '🌙', arabic: 'قمر', motion: 'float' },
  { letter: 'N', name: 'en', word: 'Nose', emoji: '👃', arabic: 'أنف' },
  { letter: 'O', name: 'oh', word: 'Orange', emoji: '🍊', arabic: 'برتقالة' },
  { letter: 'P', name: 'pee', word: 'Pen', emoji: '🖊️', arabic: 'قلم' },
  { letter: 'Q', name: 'cue', word: 'Queen', emoji: '👑', arabic: 'ملكة' },
  { letter: 'R', name: 'ar', word: 'Rain', emoji: '🌧️', arabic: 'مطر', motion: 'float' },
  { letter: 'S', name: 'ess', word: 'Sun', emoji: '☀️', arabic: 'شمس', motion: 'float' },
  { letter: 'T', name: 'tee', word: 'Tree', emoji: '🌳', arabic: 'شجرة' },
  { letter: 'U', name: 'you', word: 'Umbrella', emoji: '☂️', arabic: 'مظلة' },
  { letter: 'V', name: 'vee', word: 'Van', emoji: '🚐', arabic: 'شاحنة' },
  { letter: 'W', name: 'double-you', word: 'Water', emoji: '💧', arabic: 'ماء', motion: 'float' },
  { letter: 'X', name: 'ex', word: 'Fox', emoji: '🦊', arabic: 'ثعلب' },
  { letter: 'Y', name: 'why', word: 'Yellow', emoji: '💛', arabic: 'أصفر', motion: 'float' },
  { letter: 'Z', name: 'zed', word: 'Zebra', emoji: '🦓', arabic: 'حمار وحشي' },
]);

/**
 * How many of the alphabet the quiz actually teaches.
 *
 * Ten, not twenty-six. A child meeting English letters for the first time
 * learns a **short set well** before a long set badly: ten gives every letter
 * several turns in a sitting, so each one is met again while it is still
 * remembered, where twenty-six means one turn each and nothing sticks.
 *
 * The first ten in order, deliberately — that is the block a child already half
 * knows from the alphabet song, so the mode starts on ground they recognise.
 * Their words are also the easiest to picture: apple, ball, cat, dog, egg.
 *
 * The other sixteen are written and waiting above. Raising this number is the
 * whole of what it takes to teach more, and the only real cost is recording
 * their lines.
 */
const TAUGHT = 10;

/** What the quiz asks about. */
export const ENGLISH_LETTERS: readonly EnglishLetter[] = Object.freeze(
  ENGLISH_ALPHABET.slice(0, TAUGHT),
);

export function getEnglishLetter(letter: string): EnglishLetter | undefined {
  return ENGLISH_ALPHABET.find((entry) => entry.letter === letter);
}

/**
 * The English alphabet as the shared quiz wants it.
 *
 * The quiz knows about a letter, a name, a word and a picture — and nothing
 * about translation, because Arabic needs none. The meaning is folded into the
 * *word* here instead, so `{word}` carries "Apple — تفاحة" and the shared
 * sentence stays the same shape in both languages.
 */
export const ENGLISH_QUIZ = {
  letters: ENGLISH_LETTERS.map((entry) => ({
    letter: entry.letter,
    // The bare character, because this name is what the **guide says**: «هذا
    // حرف B», and those lines are recorded under that exact text.
    name: entry.letter,
    // And the way it is **heard** kept beside it, which this rebuilt copy used
    // to drop. `name` and `letter` are then both one character, one character
    // only ever matches exactly, and no engine writes a bare "b" for a child
    // who said "bee" — so every letter in the mode was unanswerable out loud
    // however clearly it was spoken. `entry.name` goes in because it is the
    // real spoken name ("bee", "jay") that the display name replaced.
    heard: [...(entry.heard ?? []), entry.name],
    word: `${entry.word} — ${entry.arabic}`,
    emoji: entry.emoji,
    ...(entry.motion ? { motion: entry.motion } : {}),
  })),
};
