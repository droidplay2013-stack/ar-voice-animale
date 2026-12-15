/**
 * Puts a heard sentence into the one shape a lookup can compare against.
 *
 * A speech engine hands back whatever its language model thought it heard, and
 * for Arabic that varies in ways that mean nothing to a listener and everything
 * to a string comparison. The same child saying the same letter can come back
 * as «جِيم», «جيم.», «الجيم» or «جيم » — four different strings, one answer.
 *
 * Everything here throws information away on purpose. That is safe precisely
 * because the thing being matched against is a **closed set of a few dozen
 * short words**: there is no pair of letter names that collapse onto each other
 * once the vowels are gone, so nothing is lost that was carrying meaning.
 */

/** Short vowels, sukun, shadda, tanwin, and the superscript alef. */
const MARKS = /[ً-ْٰـ]/g;

/** Anything that is not a letter, a digit or a space, in any script. */
const PUNCTUATION = /[^\p{L}\p{N} ]/gu;

/**
 * Normalises a heard phrase: diacritics gone, letter shapes unified, trimmed.
 *
 * The hamza forms collapse to bare alef because a speech engine picks between
 * أ إ آ ا by its own spelling rules, which have nothing to do with what was
 * said. Likewise ى to ي and ة to ه — a child saying «تاء» and an engine writing
 * «تا» differ by a letter nobody pronounced.
 */
export function normalizeSpoken(text: string): string {
  return text
    .replace(MARKS, '')
    // «جييييم» is «جيم». A child holding a vowel is saying the same word, and
    // an engine transcribing a held vowel writes every one of them down. Safe
    // to collapse entirely because no letter name in either alphabet has a
    // doubled letter once the shadda above has been stripped — and because
    // both sides of every comparison come through here.
    .replace(/(.)\1+/gu, '$1')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(PUNCTUATION, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * The words in a heard phrase, normalised, with the definite article stripped.
 *
 * Children answer in whole sentences — «هذا حرف الجيم» — and the engine passes
 * every word of it through. Matching has to look at the words rather than the
 * sentence, and «الجيم» has to find «جيم».
 */
export function spokenWords(text: string): readonly string[] {
  const words: string[] = [];
  for (const word of normalizeSpoken(text).split(' ')) {
    if (!word) continue;
    words.push(word);
    // Kept *alongside* the stripped form, never instead of it: «ال» is also the
    // start of real words, and دروس would otherwise be searched for as روس.
    if (word.length > 3 && word.startsWith('ال')) words.push(word.slice(2));
  }
  return words;
}
