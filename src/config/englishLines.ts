/**
 * What the genie says in the English mode.
 *
 * Config rather than code, like `guideLines.ts` and `partyLines.ts`: these are
 * recorded at build time, and the recorder has to read them without loading the
 * scene they belong to.
 *
 * The Arabic carries the teaching and the English carries the letter, which is
 * why the two are mixed inside one line rather than split into two. A child who
 * has just named a letter should hear it *called* immediately, in the language
 * it belongs to, and hear what it means in their own.
 */
export const ENGLISH_LINES = {
  welcome: 'هيا نتعلّم الحروف الإنجليزية! 🇬🇧',
  /** Asked with the dust already forming, so it stays short. */
  ask: 'ما هذا الحرف؟',
  /** `{name}` is the capital itself, said aloud in English. */
  correct: 'أحسنت! هذا حرف {name} 🎉',
  /** Plainly wrong, and plainly invited to try again. Never a scolding. */
  again: 'لا، ليس هذا الحرف. جرّب مرّة أخرى!',
  /** `{word}` already carries the English word and what it means. */
  word: '{name} أوّل حرف في {word}',
} as const;
