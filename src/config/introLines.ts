import { ARABIC_LETTERS } from './arabic';
import { ARABIC_LINES } from './arabicLines';

/**
 * What the genie says while introducing an animal.
 *
 * **Every line here is one the recorder has already read.** That is the whole
 * design of this file, and it was learned the hard way: these started as string
 * literals inside `fx/IntroShow.ts`, which the voice baker cannot load because
 * it pulls in three.js, so not one of them was ever recorded. The genie
 * appeared, mouthed four sentences, and a child who cannot read watched him in
 * silence — while every other line in the game spoke.
 *
 * Moving them here made them *bakeable*. Sourcing them from the letter quiz's
 * own bank makes them **spoken today**, with no recording run at all, and the
 * child hears the same words for the same letter in both modes.
 *
 * So: before adding a line here, check it against `config/voiceClips.ts`. A new
 * sentence is a silent one until someone spends the quota, and a silent genie
 * is indistinguishable from a broken one.
 */
export const INTRO_LINES = {
  /**
   * Said as the genie appears.
   *
   * It was «مرحباً! أنا فوفو.» — his name, which is the natural thing to open
   * with and the one thing the bank does not hold on its own. It waits for a
   * bake; until then he greets the child in words that have a voice.
   */
  greeting: ARABIC_LINES.welcome,
  /** The question, after which the show waits for the child. */
  ask: ARABIC_LINES.ask,
  /**
   * The handover, as the animal walks out of the dust.
   *
   * This is dog-specific, and the dog is the only animal with assets. When a
   * second one arrives this needs a line per animal — and a recording each.
   */
  meet: 'انظر! هذا كلبي.',
} as const;

/**
 * What the genie says once the child has the letter: praise, then the link.
 *
 * «أحسنت! هذا حرف كاف» then «كاف أوّل حرف في كلب» — the quiz's own two
 * sentences, recorded, and the pair the child already knows from that mode.
 *
 * `name` is the letter's **name**, «كاف», not its shape «ك»: the recordings say
 * the name, and a child hears a name rather than a glyph.
 */
export function introPraiseLines(name: string, word: string): readonly string[] {
  return [
    ARABIC_LINES.correct.replace('{name}', name),
    ARABIC_LINES.word.replace('{name}', name).replace('{word}', word),
  ];
}

/**
 * The spoken name of a letter shape — «ك» becomes «كاف».
 *
 * Falls back to the shape itself for anything outside the table, which reads
 * oddly but says *something*; the alternative is a sentence with a hole in it.
 */
export function letterNameOf(letter: string): string {
  return ARABIC_LETTERS.find((entry) => entry.letter === letter)?.name ?? letter;
}
