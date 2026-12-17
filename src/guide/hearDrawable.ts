/**
 * Turns «ارسم لي قطة» into the cat.
 *
 * The studio had no ears at all. `config/drawables.ts` has carried a `phrases`
 * list on every entry from the beginning — «قطة», «قطه», «بسة» for the cat —
 * with a comment saying it was for when voice landed, and a `findDrawableByPhrase`
 * helper whose only caller was its own test. Voice landed in the quiz and in
 * the dog's mode and never here, so a child asking the genie to draw something
 * was heard by nothing and could only press one of three buttons.
 *
 * **This is a harder match than the quiz's**, in two ways that decide the whole
 * design:
 *
 * 1. **Forty candidates, not four.** The quiz narrows the field to the letters
 *    on offer, which is most of why it can afford to be generous. Here the
 *    whole catalogue is live, by design — the point of asking out loud is that
 *    the child is not limited to what is on the buttons — so the collision risk
 *    is an order of magnitude higher and the rules have to be tighter.
 * 2. **The thing asked for is inside a sentence.** Nobody says «قطة». They say
 *    «ارسملي قطة» or «بدي قطة يا فوفو», so containment is not a concession
 *    here, it is the ordinary case.
 *
 * Those two pull in opposite directions, and the single-character names are
 * where they collide: the alphabet's phrases include bare letters, and a bare
 * letter searched for inside a sentence matches nearly every sentence. So a
 * one-character name is only ever matched against a **short** utterance, the
 * same rule the quiz arrived at for the same reason.
 *
 * **It never guesses.** Below the floor, or a tie at the top, draws nothing:
 * the genie says it did not catch that. Drawing the nearest thing in the
 * catalogue would put a house in front of a child who asked for a horse, which
 * teaches them that speaking does not work.
 */

import type { Drawable } from '@/config/drawables';
import { score } from '@/voice/nameScore';
import { normalizeSpoken, phoneticFold, spokenWords } from '@/voice/spokenText';

/** Below this it is not a name, only a word shaped a little like one. */
const FLOOR = 40;

/**
 * A name this short is only heard when it is the whole utterance.
 *
 * Measured, not guessed. «بدي سيارة يا فوفو» drew nothing, because «يا» — the
 * letter ياء with its hamza dropped — scored as high as «سيارة» and a tie is
 * not a request; «يا فوفو» is simply how a child addresses the genie. One and
 * two character names are words of ordinary Arabic before they are anything
 * in this table, and a child who wants the letter says it on its own.
 */
const WHOLE_UTTERANCE_UNDER = 3;

/** Every spelling that counts as asking for this drawable. */
function namesFor(drawable: Drawable, fold: (word: string) => string): readonly string[] {
  const names = new Set<string>();
  const add = (value: string): void => {
    const word = fold(normalizeSpoken(value));
    if (word) names.add(word);
  };

  add(drawable.name);
  // «با» for «باء»: both how a child says it and what an engine writes down.
  if (drawable.name.endsWith('ء')) add(drawable.name.slice(0, -1));
  for (const phrase of drawable.phrases) add(phrase);

  return [...names];
}

/**
 * Which drawable the child asked for, if any.
 *
 * `catalogue` is the whole table on purpose. Restricting it to the three on
 * offer would make the matcher more accurate and the feature pointless — a
 * child who can only ask for what is already on screen has gained nothing over
 * pressing it.
 */
/**
 * Which drawable the child asked for, across every reading the engine offered.
 *
 * **The engine returns five readings of each utterance and the studio was
 * using one.** That is not a tuning choice, it is the defect: `maxAlternatives`
 * is set to five precisely because Chrome's top pick is often an ordinary
 * Arabic sentence that asks for nothing while the second or third holds the
 * word the child said. The quiz walks the list (`VoiceAnswering.consider`) and
 * so does the dog (`Game.obey`); the studio took `transcript` alone and
 * declined, out loud, requests that were sitting one rank down.
 *
 * Best first, and the first reading that names something unambiguously wins —
 * the engine ranks by confidence, so an earlier reading is the better evidence
 * when two disagree. Every guard in `hearDrawable` still applies to each
 * reading on its own, so a reading that ties, or scores below the floor, is
 * passed over rather than accepted: walking the list widens what can be heard,
 * never what can be guessed.
 */
export function hearDrawableAmong(
  readings: readonly string[],
  catalogue: readonly Drawable[],
): Drawable | undefined {
  for (const reading of readings) {
    const asked = hearDrawable(reading, catalogue);
    if (asked) return asked;
  }
  return undefined;
}

export function hearDrawable(
  transcript: string,
  catalogue: readonly Drawable[],
): Drawable | undefined {
  // Strictly first, phonetically only if that found nothing — the same
  // fall-through the quiz relies on. Folding only ever merges names, so
  // wherever the strict pass has an exact hit the phonetic pass has that hit
  // and its pair's too, which is a tie, and a tie is not an answer.
  return (
    pick(transcript, catalogue, (word) => word, true) ??
    pick(transcript, catalogue, phoneticFold, false)
  );
}

function pick(
  transcript: string,
  catalogue: readonly Drawable[],
  fold: (word: string) => string,
  loose: boolean,
): Drawable | undefined {
  const words = [...spokenWords(transcript)].map(fold);
  // The phrase with its spaces closed up, because an engine unsure of a short
  // word splits it: «قط ة».
  const joined = fold(normalizeSpoken(transcript).replace(/ /g, ''));
  const spoken = words.length;
  if (joined) words.push(joined);
  if (words.length === 0) return undefined;

  let best: { drawable: Drawable; score: number } | undefined;
  let runnerUp = 0;

  for (const drawable of catalogue) {
    // **A letter has to be named exactly; a shape may be found inside a
    // sentence.** The two populations in this table carry completely different
    // risk. «قطة» and «عصفور» are long and distinctive and are safe to look
    // for anywhere. The letters' names are two and three characters long and
    // are ordinary Arabic: «بدي مي» — a child asking their mother for water —
    // came within one character of «ميم» and had the genie draw a letter
    // nobody asked for. A child who wants a letter says the letter.
    const exactOnly = drawable.kind === 'letter';

    let mine = 0;
    for (const name of namesFor(drawable, fold)) {
      if (name.length < WHOLE_UTTERANCE_UNDER && !(spoken === 1 && words[0] === name)) continue;
      for (const word of words) {
        const hit = score(word, name, loose);
        if (exactOnly && hit < 100) continue;
        mine = Math.max(mine, hit);
      }
    }
    if (mine === 0) continue;

    if (!best || mine > best.score) {
      runnerUp = best?.score ?? 0;
      best = { drawable, score: mine };
    } else if (mine > runnerUp) {
      runnerUp = mine;
    }
  }

  if (!best || best.score < FLOOR) return undefined;
  // Two things named equally well — «قطة ولا كلب؟» — is not a request.
  if (best.score === runnerUp) return undefined;
  return best.drawable;
}
