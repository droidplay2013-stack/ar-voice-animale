/**
 * What the genie says in the Arabic letters quiz.
 *
 * Config rather than code, like every other line bank: these are recorded at
 * build time and the recorder must read them without loading the scene.
 *
 * Shorter than the English mode's, because nothing here has to be translated —
 * the letter, the word and the sentence are all in the child's own language, so
 * the line can simply be the sentence.
 */
export const ARABIC_LINES = {
  welcome: 'هيا نتعرّف على الحروف العربية!',
  ask: 'ما هذا الحرف؟',
  /** `{name}` is the letter's name, not its shape: جيم, not ج. */
  correct: 'أحسنت! هذا حرف {name} 🎉',
  /**
   * Says plainly that it was wrong, and in the same breath asks again.
   *
   * It used to be «قريب! انظر مرة أخرى…», which never actually told the child
   * anything: a four-year-old hears "close!" as approval and presses the same
   * button again. Being told *no* is the whole lesson — what must not follow it
   * is a score, a red flash or a dead end.
   */
  again: 'لا، ليس هذا الحرف. جرّب مرّة أخرى!',
  /** `{name}` the letter, `{word}` what it begins. */
  word: '{name} أوّل حرف في {word}',
} as const;
