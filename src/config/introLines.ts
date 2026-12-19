/**
 * What the genie says while introducing an animal.
 *
 * **These used to be string literals inside `fx/IntroShow.ts`**, which is why
 * not one of them has a recording: the voice baker reads the line banks in this
 * folder and cannot load a module that pulls in three.js. So the whole
 * introduction — the greeting, the question, the arrival — played as silent
 * text on screen while every other line in the game spoke. Here they can be
 * recorded like the rest, in one `npm run bake:voice`.
 *
 * Config rather than code, like every other line bank here, because these are
 * recorded at build time and the recorder must read them without loading the
 * scene they belong to.
 */
export const INTRO_LINES = {
  /** Said as the genie appears. */
  greeting: 'مرحباً! أنا فوفو.',
  /** The question, after which the show waits for the child. */
  ask: 'ما هذا الحرف؟',
  /**
   * The answer, once the child has it: «ك مثل كلب!».
   *
   * It replaced «أحسنت! {letter}… أول حرف من» — a sentence about spelling, said
   * to a child who cannot read yet. The point is not that the word begins with
   * the letter; it is that the letter *is* the dog about to walk onto the
   * table, which is the thing this whole introduction exists to say.
   */
  like: '{letter} مثل {word}!',
  /** And the handover to the animal itself. */
  meet: 'هيا نلتقي به!',
} as const;

/** The praise line for one animal, with its letter and its name filled in. */
export function introLikeLine(letter: string, word: string): string {
  return INTRO_LINES.like.replace('{letter}', letter).replace('{word}', word);
}
