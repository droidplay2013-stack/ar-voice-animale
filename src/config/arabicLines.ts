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
  /**
   * **He says his name before he says anything else.**
   *
   * It used to be «هيا نتعرّف على الحروف العربية!», which announced a subject
   * the way a textbook does and left the child looking at a stranger. A
   * four-year-old needs to know who is talking to them and what is being asked
   * of them, in that order, and needs it in one breath — asked for as «مقدمة
   * قصيرة عن نفسه… اجعل المقدمة قصيرة ما أمكن».
   *
   * Two clauses and no more: a name, and the game. Everything else about the
   * mode is already on screen, and `ask` follows this immediately.
   *
   * **Shorter again, and said rather than announced.** «مرحباً! أنا فوفو…
   * احزر الحرف معي!» took 4.7 seconds to say — the greeting, the ellipsis and
   * an imperative, read in the deliberate register that heavy vowelling puts a
   * speech engine into. A child met a herald. «هيا نحزر» is the same
   * information in half the time and invites rather than instructs: he is
   * going to play too. Asked for as «اجعل التعريف جيد وعفوي مناسب للاطفال».
   *
   * Read by the dog's introduction too, through `INTRO_LINES.greeting`, where
   * the child also begins by guessing a letter.
   */
  welcome: 'أنا فوفو! هيا نحزر الحروف.',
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
