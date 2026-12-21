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
  return (
    text
      .replace(MARKS, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(PUNCTUATION, ' ')
      // **Case first, then the doubles.** This ran the other way round, and a
      // repeat is only a repeat once both halves are the same character: a
      // transcript that capitalises its first letter — which is every
      // sentence Scribe returns — kept its double. «Ee» stayed «ee», and `E`
      // was then compared against a name of one character, which scores
      // nothing; «ef» is one edit from «ee», so a child saying E out loud was
      // told they had said **F**. A wrong letter, confidently, from a
      // perfectly transcribed answer.
      .toLowerCase()
      // «جييييم» is «جيم». A child holding a vowel is saying the same word, and
      // an engine transcribing a held vowel writes every one of them down. Safe
      // to collapse entirely because no letter name in either alphabet has a
      // doubled letter once the shadda above has been stripped — and because
      // both sides of every comparison come through here.
      .replace(/(.)\1+/gu, '$1')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Consonants an Arabic speech engine swaps for one another.
 *
 * `normalizeSpoken` throws away what *nobody said* — vowel marks, hamza
 * shapes, punctuation. This throws away what the **engine** could not tell
 * apart, which is a different and much more dangerous kind of loss, and it is
 * why it lives in a second pass rather than in the normaliser.
 *
 * Every group here is one place of articulation heard twice: the emphatic
 * pairs a microphone on a phone cannot separate (ت/ط, د/ض, س/ص), the sounds
 * that merge in ordinary speech across the Arab world (ذ/ظ/ز, and ج, which is
 * /ʒ/ in the Levant and lands on ز as often as not), the two throat
 * consonants a child of four cannot yet keep apart from ه, and ق/ك.
 *
 * **What it costs.** Letter names inside one group collapse onto each other:
 * «دال» and «ذال» become the same word, as do «سين» and «شين», «قاف» and
 * «كاف», «عين» and «غين». That is affordable only because of what the
 * caller does with a tie: two letters named equally well is not an answer, so
 * the worst this can do where both are on offer is refuse — which is what the
 * stricter comparison was already doing. Where only one of a pair is among the
 * four, it is the difference between an answer and «لم أسمعك جيداً».
 */
const CONFUSABLE: readonly (readonly string[])[] = [
  ['ت', 'ث', 'ط'],
  ['د', 'ذ', 'ض', 'ظ', 'ز', 'ج'],
  ['س', 'ص', 'ش'],
  ['ح', 'خ', 'ه'],
  ['ق', 'ك'],
  ['ع', 'غ'],
];

/** Each confusable consonant to the one that stands for its whole group. */
const FOLDED = new Map<string, string>(
  CONFUSABLE.flatMap((group) => group.map((letter) => [letter, group[0] as string])),
);

/**
 * A word reduced to the sounds the engine can actually be trusted on.
 *
 * Applied to **both** sides of a comparison, and only after the strict pass has
 * found nothing. Long vowels are deliberately left alone: folding ا, و and ي
 * together turns «واو» into a single repeated character, and a one-character
 * name matches nothing — or everything.
 */
export function phoneticFold(word: string): string {
  let folded = '';
  for (const character of word) folded += FOLDED.get(character) ?? character;
  // Folding can create a double that was not there: «زاي» and «دال» both
  // open with the same sound once folded, and the comparison should not be
  // thrown by a repeat the fold itself invented.
  return folded.replace(/(.)\1+/gu, '$1');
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
