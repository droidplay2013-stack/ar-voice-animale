/**
 * Turns what a child said to the dog into a command.
 *
 * The same problem as naming a letter and the same answer, because it is the
 * same child and the same engine: nothing arrives in the shape the table
 * holds. «اجلس» comes back as «إجلس» or «اجلس يا كلبي» or «أجلس», and the
 * recogniser adds a hamza nobody said. So the comparison is **scored**, over
 * normalised words, and a phrase wins only if it beats the runner-up.
 *
 * Unlike the quiz there are no four choices to narrow the field to — every
 * command in the table is always on offer. That makes a wrong answer cheaper
 * than it is in the quiz (a dog that sits when asked to stand is funny, not
 * discouraging) but a *spurious* one more expensive: a child chatting to a
 * parent must not have the dog running across the room. So the floor is higher
 * here than it is for letters, and a phrase matched only approximately has to
 * be a long one.
 */

import { COMMAND_DEFINITIONS, type CommandDefinition } from '@/config/commands';
import { normalizeSpoken, spokenWords } from '@/voice/spokenText';
import type { CommandAction } from './Command';

/** Below this, it is conversation rather than an instruction. */
const FLOOR = 70;

/** An approximate match needs a phrase at least this long to be believable. */
const MIN_FUZZY_LENGTH = 4;

interface Scored {
  readonly action: CommandAction;
  readonly score: number;
}

/** Every normalised spelling that counts as this command. */
function phrasesFor(definition: CommandDefinition): readonly string[] {
  const phrases = new Set<string>();
  for (const phrase of definition.phrases) {
    const normalised = normalizeSpoken(phrase);
    if (normalised) phrases.add(normalised);
  }
  return [...phrases];
}

function commonPrefix(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let shared = 0;
  while (shared < limit && a[shared] === b[shared]) shared++;
  return shared;
}

/** Levenshtein distance, abandoned once it passes `limit`. */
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
 * How well a heard sentence asks for one phrase, 0 to 100.
 *
 * A command may be several words — «جيب الكرة» — so the whole sentence is
 * searched for it, not only its individual words. That is also why containing
 * the phrase scores so highly: «يا كلب جيب الكرة بسرعة» contains the command
 * exactly and is exactly what a child says.
 */
function score(heard: string, words: readonly string[], phrase: string): number {
  if (heard === phrase) return 100;
  // A phrase of two or more words, found verbatim, outranks a single word
  // found exactly. «بسرعة» is one of the words for *run* and it is also an
  // adverb a child hangs on the end of anything — so «هيا جيب الكرة بسرعة»
  // was making the dog run instead of fetch. Two words together are hardly
  // ever a coincidence; one common word often is.
  if (phrase.includes(' ') && heard.includes(phrase)) return 97;
  if (words.includes(phrase)) return 95;

  // A single short word has to be said exactly. «قف» is two characters, and
  // one character away from it is «وقف», «كف», «صف» — different words, two of
  // which are different commands.
  if (phrase.length < MIN_FUZZY_LENGTH) return 0;

  let best = 0;
  for (const word of words) {
    if (word === phrase) return 95;
    const distance = distanceWithin(word, phrase, 1);
    // Agreeing on the opening sound is required, exactly as it is for letters:
    // it is the part an engine gets right most reliably, and without it any
    // word within one edit of a command becomes that command.
    if (distance <= 1 && commonPrefix(word, phrase) > 0) best = Math.max(best, 75);
  }
  return best;
}

/**
 * The command in a heard sentence, or nothing.
 *
 * Never a guess. A sentence with no command in it, or one that asks for two
 * equally well, returns nothing and the dog carries on doing what it was
 * doing — which is the right answer to being talked past.
 */
export function parseCommand(
  transcript: string,
  table: readonly CommandDefinition[] = COMMAND_DEFINITIONS,
): CommandAction | undefined {
  const heard = normalizeSpoken(transcript);
  if (!heard) return undefined;
  const words = spokenWords(transcript);

  let best: Scored | undefined;
  let runnerUp = 0;

  for (const definition of table) {
    let mine = 0;
    for (const phrase of phrasesFor(definition)) {
      mine = Math.max(mine, score(heard, words, phrase));
    }
    if (mine === 0) continue;

    if (!best || mine > best.score) {
      runnerUp = best?.score ?? 0;
      best = { action: definition.action, score: mine };
    } else if (mine > runnerUp) {
      runnerUp = mine;
    }
  }

  if (!best || best.score < FLOOR) return undefined;
  if (best.score === runnerUp) return undefined;
  return best.action;
}
