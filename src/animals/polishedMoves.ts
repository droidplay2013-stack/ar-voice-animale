import { AnimalClip } from './Animal';
import { CommandAction } from '@/commands/Command';

/**
 * The four moves the dog does well.
 *
 * The model has animations for more than this, and the game offers more than
 * this — but these four are the ones that read as a dog doing something rather
 * than a mesh changing pose. Named by the person who watched a child use it:
 * «الحركات المتقنة للكلب هي الجلوس والوقوف والمصافحة والتدحرج».
 *
 * **One of the four was not what it was called.** «الجلوس» was `AnimalClip.Sit`
 * until the curves were measured: it lies the dog down with its head on the
 * floor, and no sitting pose exists anywhere in this model. The move is still
 * one of the four the dog does well — it is a clean animation — but it is
 * `LieDown` now, and the word the child says is «نم».
 *
 * They are what the genie teaches and what the button bar puts first. The rest
 * stay reachable — nothing was taken away — but they are offered second, and
 * the child is never sent to one of them by name.
 *
 * One list, read by the lesson, the buttons and the line the genie says, so
 * the two cannot drift apart. The order is the order a child meets them in:
 * sit first because it is the shortest word and the best recognised, and the
 * two tricks last because they are the reward for having got that far.
 *
 * **No prompt lives here any more.** Each move used to carry the sentence the
 * genie says to ask for it, so that a taught move could not arrive mute. The
 * lesson now teaches one word and stops, so three of those four sentences
 * were fields claiming something nothing ever said — and a test guarding a
 * field like that guards nothing. What is still true of all four is that a
 * child can ask for them out loud, and that is what is tested now.
 */
export const POLISHED_MOVES: readonly {
  readonly action: CommandAction;
  readonly clip: AnimalClip;
}[] = Object.freeze([
  { action: CommandAction.LieDown, clip: AnimalClip.LieDown },
  { action: CommandAction.Stand, clip: AnimalClip.Stand },
  { action: CommandAction.ShakePaw, clip: AnimalClip.ShakePaw },
  { action: CommandAction.RollOver, clip: AnimalClip.RollOver },
]);

/** Just the clip names, for ordering the button bar. */
export const POLISHED_CLIPS: readonly string[] = Object.freeze(
  POLISHED_MOVES.map((move) => move.clip as string),
);

/**
 * The button bar's order: the four the dog does well, then everything else.
 *
 * A function rather than a line inside the screen so that a test can hold the
 * order without reading the screen's source text — a source check passes
 * happily if the constant is renamed out from under it, which is exactly how
 * this one first slipped through.
 *
 * Unknown clips keep the order they arrived in. A polished clip the model did
 * not ship is dropped rather than drawn as a dead button.
 */
export function orderClipButtons(actions: readonly string[]): {
  readonly polished: readonly string[];
  readonly extras: readonly string[];
} {
  return Object.freeze({
    polished: POLISHED_CLIPS.filter((clip) => actions.includes(clip)),
    extras: actions.filter((clip) => !POLISHED_CLIPS.includes(clip)),
  });
}
