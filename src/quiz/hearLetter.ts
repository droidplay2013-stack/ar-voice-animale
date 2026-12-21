/**
 * Turns what a child said into which letter they meant.
 *
 * The hard part is not recognition — the browser does that — it is that almost
 * nothing arrives in the shape the table holds. Asked «ما هذا الحرف؟» a
 * five-year-old says «جيم», or «ج», or «حرف الجيم», or «هذا جيم يا فوفو», and
 * the engine adds its own errors on top: a held vowel written out, a hamza
 * nobody said, one letter misheard for a neighbour. Every one of those is the
 * same answer, and an exact string comparison finds none of them.
 *
 * **Scored, not matched.** Each of the four letters on offer is given a score
 * for how well anything in the phrase names it, and the best one wins — but
 * only if it beats the runner-up outright. That is what makes being generous
 * safe: «سين» and «شين» differ by one character, so a loose rule matches both,
 * and the one the child actually said still scores higher.
 *
 * **It never guesses.** Nothing above the floor, or a tie at the top, returns
 * nothing — the guide says it did not catch that and the child goes again.
 * Picking the nearest letter regardless would mark a child wrong for a word
 * they never said, which is the one thing that stops them answering out loud.
 */

import { normalizeSpoken, phoneticFold, spokenWords } from '@/voice/spokenText';
import { score } from '@/voice/nameScore';

/** The little a matcher needs to know about one letter. */
export interface HearableLetter {
  /** The letter itself, which is what `answer()` takes. */
  readonly letter: string;
  /** What it is called: «جيم», or «bee» for English. */
  readonly name: string;
  /** Extra things a child or an engine might produce for it. */
  readonly heard?: readonly string[];
}

/** Below this, it is not a name — it is a different word that looks a bit like one. */
const FLOOR = 40;

/**
 * One-character names that are also ordinary words, and so cannot be trusted
 * inside a sentence.
 *
 * **Why the rule they replace was too broad.** A bare letter found anywhere in
 * a phrase used to be ignored once the child had said more than two words,
 * because «it is a B» named A and B equally well and was thrown away as
 * ambiguous. That reasoning is about `a` and `i` and nothing else: they are
 * the article and the pronoun, so they turn up in sentences that are not about
 * them. No English sentence contains a standalone «b» or «h» by accident.
 *
 * It mattered much more once the game started hearing through Scribe, which —
 * unlike the browser's recogniser — waits for the end of a sentence instead of
 * cutting at the first pause. So the transcripts grew from «B» to «It is a B»,
 * and a child naming the letter perfectly, transcribed perfectly, got nothing:
 * «يسمع صوتي ويفهمهم لكن لا يعطي جواب صحيح».
 *
 * The Arabic particles are here for the same reason rather than a reported
 * fault: و, ب, ل, ك and ف are words in their own right, and the quiz's own
 * letters include four of them.
 */
const WORDS_IN_THEIR_OWN_RIGHT: ReadonlySet<string> = new Set([
  'a',
  'i',
  'و',
  'ب',
  'ل',
  'ك',
  'ف',
]);

/**
 * Every spelling that counts as naming this letter.
 *
 * Derived rather than listed, with `heard` for what no rule covers. The two
 * derivations are the shapes that come back constantly: the bare letter on its
 * own, and the name with its final hamza dropped — «با» for «باء», which is
 * both how a child says it and what an engine usually writes down.
 */
function namesFor(entry: HearableLetter, fold: (word: string) => string): readonly string[] {
  const names = new Set<string>();
  const add = (value: string): void => {
    const word = fold(normalizeSpoken(value));
    if (word) names.add(word);
  };

  add(entry.letter);
  add(entry.name);
  if (entry.name.endsWith('ء')) add(entry.name.slice(0, -1));
  for (const extra of entry.heard ?? []) add(extra);

  return [...names];
}

/**
 * Which of `choices` the child named, if any.
 *
 * Matching is restricted to the four on offer. The alphabet is full of names
 * that sound alike — «سين» and «شين», «دال» and «ذال» — and an engine choosing
 * between all ten is wrong far more often than one choosing between four.
 * Narrowing the field is free accuracy, and the four buttons are already the
 * question.
 */
export function hearLetter(
  transcript: string,
  choices: readonly string[],
  alphabet: readonly HearableLetter[],
): string | undefined {
  // **Strictly first, phonetically only if that found nothing.**
  //
  // What makes the second pass safe is not the order but the fall-through.
  // Folding only ever *merges* names — «دال» onto «ذال», «قاف» onto «كاف» — so
  // wherever the strict pass has an exact hit the phonetic pass has that hit
  // and its pair's as well, which is a tie, and a tie is not an answer. The
  // two passes therefore cannot disagree about a letter: the second can only
  // add one where the first found none.
  //
  // The order is kept anyway, because it says which pass is the authority and
  // costs a few microseconds on the utterances that never needed the fold.
  return (
    pick(transcript, choices, alphabet, (word) => word, true) ??
    pick(transcript, choices, alphabet, phoneticFold, false)
  );
}

function pick(
  transcript: string,
  choices: readonly string[],
  alphabet: readonly HearableLetter[],
  fold: (word: string) => string,
  loose: boolean,
): string | undefined {
  const words = [...spokenWords(transcript)].map(fold);
  // The whole phrase with its spaces closed up, because an engine that is
  // unsure of a short word splits it: «جي م» for «جيم».
  const joined = fold(normalizeSpoken(transcript).replace(/ /g, ''));
  // Counted before the joined form is added, so it is the number of words the
  // child actually said.
  const spoken = words.length;
  if (joined) words.push(joined);
  if (words.length === 0) return undefined;

  let best: { letter: string; score: number } | undefined;
  let runnerUp = 0;

  for (const letter of choices) {
    const entry = alphabet.find((candidate) => candidate.letter === letter);
    if (!entry) continue;

    let mine = 0;
    for (const name of namesFor(entry, fold)) {
      // A one-character name that is also a word is only looked for in a
      // **short** utterance — see `WORDS_IN_THEIR_OWN_RIGHT`. Every other bare
      // letter is read wherever it appears, because nothing else in a sentence
      // looks like it.
      if (name.length <= 1 && spoken > 2 && WORDS_IN_THEIR_OWN_RIGHT.has(name)) continue;
      for (const word of words) mine = Math.max(mine, score(word, name, loose));
    }
    if (mine === 0) continue;

    if (!best || mine > best.score) {
      runnerUp = best?.score ?? 0;
      best = { letter, score: mine };
    } else if (mine > runnerUp) {
      runnerUp = mine;
    }
  }

  if (!best || best.score < FLOOR) return undefined;
  // A tie at the top is two letters named equally well — «جيم ولا سين؟», or a
  // word that is one edit from both. Either way it is not an answer.
  if (best.score === runnerUp) return undefined;
  return best.letter;
}
