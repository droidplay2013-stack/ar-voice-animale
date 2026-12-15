/**
 * What the genie says when the dog arrives.
 *
 * The mode had no words at all: a dog appeared on the table and the child was
 * left to discover, on their own, that it could be spoken to. Nobody
 * discovers that. The one thing this mode needs said out loud is that talking
 * is how it works, and then an example of something to say — a child given a
 * rule does nothing with it, and a child given a sentence repeats it.
 *
 * Config rather than code, like every other line bank here, because these are
 * recorded at build time and the recorder must read them without loading the
 * scene they belong to.
 */
export const ANIMAL_LINES = {
  /** Said the moment the dog is put down on a real surface. */
  greeting: 'انظر! هذا كلبي.',
  /** The rule, in the fewest words that carry it. */
  invite: 'كلّمه بصوتك… هو يسمعك!',
  /** A sentence to repeat, because a rule alone is not a thing a child can do. */
  example: 'جرّب أن تقول: اجلس',
} as const;

/** How long each line is left on screen before the next, in seconds. */
export const ANIMAL_LINE_GAP = 2.6;
