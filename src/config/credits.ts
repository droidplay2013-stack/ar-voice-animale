import { ANIMALS } from './animals';

/**
 * The credits the licences of the shipped assets actually require.
 *
 * **This is an obligation, not a courtesy.** The dog model is CC-BY 4.0 and the
 * bark recording is CC BY-SA 3.0; both demand attribution wherever the work is
 * used, and a game is where this work is used. The text sat in
 * `config/animals.ts` as an `attribution` field that nothing ever rendered,
 * and `docs/ROADMAP.md` carried "needs a credits entry in the UI before the
 * project is presented" as a known follow-up for the whole life of the project.
 * A line in a README is not a credit in the work.
 *
 * Derived from the animal table rather than typed out again, so adding an
 * animal brings its credit with it — see `credits.test.ts`, which fails if one
 * is declared and not shown.
 */

/** Credits for assets that are not an animal: sound, music, fonts. */
const OTHER_SHIPPED_CREDITS: readonly string[] = Object.freeze([
  'Sound: "Barking of a dog" from Wikimedia Commons, licensed under CC BY-SA 3.0.',
]);

/** Every line that must appear in `public/credits.html`, in a stable order. */
export function creditLines(): readonly string[] {
  const fromAnimals = ANIMALS.filter(
    (animal) => animal.available && animal.attribution,
  ).map((animal) => animal.attribution as string);
  return [...fromAnimals, ...OTHER_SHIPPED_CREDITS];
}
