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
 * Levenshtein distance, stopped as soon as it passes `limit`.
 *
 * The limit is not an optimisation — it is what keeps the comparison honest.
 * Without it a long misheard word scores a distance against every short name
 * and the arithmetic starts proposing answers for phrases that contain none.
 */
function distanceWithin(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (previous[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (previous[j - 1] as number) + cost,
      );
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > limit) return limit + 1;
    previous = row;
  }
  return previous[b.length] as number;
}

/**
 * How well one heard word names one letter, 0 to 100.
 *
 * The bands are ordered by how much of the word had to be *assumed*: nothing
 * for an exact hit, a little for a word that one contains, more for a word
 * that had to be corrected. A single letter is only ever matched exactly —
 * «ج» is one character, and one character away from it is a different letter.
 */
function score(heard: string, name: string, loose: boolean): number {
  if (heard === name) return 100;
  if (name.length <= 1 || heard.length <= 1) return 0;

  // One extra character at the end, no more — a word half-said («جي» for
  // «جيم») or one the engine ran on («جيمم»). Beyond that the shared opening
  // stops meaning anything: «بابا» opens with «با» and is not an answer.
  if (
    Math.abs(heard.length - name.length) <= 1 &&
    (heard.startsWith(name) || name.startsWith(heard))
  ) {
    return 75;
  }
  // Containment needs a name long enough to be unmistakable. At two
  // characters it is not: «با» sits inside «تعبان», and a child saying «انا
  // تعبان» to their mother was being marked as answering «باء».
  //
  // And it is withheld from the phonetic pass, along with the correction
  // below. Generosity does not add, it multiplies: «بدي مي» — a child asking
  // their mother for water — runs together into «بديمي», which once folded
  // *contains* the folded «جيم», and «كيف حالك» is one further edit from the
  // folded «قاف». Both were answering the quiz.
  //
  // **The fold replaces the edit allowance rather than joining it.** It is
  // already a substitution's worth of forgiveness, spent where it is known to
  // be needed — on the consonant the engine confuses — and that is the whole
  // of what the second pass gets. It costs nothing: every misrecognition it
  // is there to catch lands exactly on the name once folded, not near it.
  if (!loose) return 0;
  if (name.length >= 3 && heard.includes(name)) return 70;

  const allowed = name.length >= 4 ? 2 : 1;
  const distance = distanceWithin(heard, name, allowed);
  if (distance > allowed) return 0;

  const lead = commonPrefix(heard, name);
  // A corrected word has to agree on its first sound. Without that rule
  // «أين» is one edit from «سين» and a child asking their mother «أين
  // الكرة؟» answers the quiz with س. The opening consonant is also the part
  // an engine gets right most reliably, so demanding it costs almost nothing.
  if (lead === 0) return 0;

  // The shared opening then breaks ties between names the same distance away,
  // and those ties are the common case rather than the exotic one: «جين» is
  // one edit from «جيم» *and* from «سين», and without this it reads as an
  // ambiguous answer and is thrown away — where a listener would have no doubt.
  return (distance <= 1 ? 60 : 45) + lead;
}

/** How many characters two words open with in common. */
function commonPrefix(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let shared = 0;
  while (shared < limit && a[shared] === b[shared]) shared++;
  return shared;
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
      // A name of one character is only looked for in a **short** utterance.
      // «a» is the commonest word in English and «I» is a pronoun, so a bare
      // letter found anywhere in a sentence collides constantly: "it is a B"
      // named A and B equally well and was thrown away as ambiguous. A child
      // answering says the letter, at most with one word beside it.
      if (name.length <= 1 && spoken > 2) continue;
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
