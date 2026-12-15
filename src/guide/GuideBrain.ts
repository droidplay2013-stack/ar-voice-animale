import type { Drawable } from '@/config/drawables';
import type { GuideExpression } from '@/fx/GuideCharacter';

/**
 * One thing the genie does: says a line, optionally draws, optionally offers a
 * new set of things to choose from.
 *
 * Plain data. Whatever produces it — a phrase table or a language model — hands
 * back this and nothing else, so a model can never reach past the game's rules
 * into the scene. The AI layer produces `GuideTurn` objects and stops there,
 * exactly as `docs/AI.md` requires of the command parser.
 */
export interface GuideTurn {
  /** What the genie says, in Arabic. */
  readonly line: string;
  readonly expression: GuideExpression;
  /** What to form in dust, if this turn draws something. */
  readonly draw?: Drawable;
  /** What to offer the child next. Empty means "keep the current offer". */
  readonly offer?: readonly Drawable[];
}

/**
 * The genie's mind.
 *
 * Two implementations, the same shape as `CommandParser`'s two:
 *
 *  - `ScriptedGuideBrain` — a phrase table. Offline, instant, free, always available.
 *  - `ClaudeGuideBrain`   — natural conversation, needs a network and a backend
 *                           proxy that holds the key (see `docs/AI.md`).
 *
 * Both are async so that swapping one for the other changes a single line in the
 * composition root and nothing else. A failing or slow model falls back to the
 * scripted brain; the child never sees an error, at worst the genie says
 * something simpler.
 */
export interface GuideBrain {
  readonly id: string;
  /** Opens the conversation and offers the first choices. */
  greet(): Promise<GuideTurn>;
  /** Answers a choice the child made. */
  respondTo(choice: Drawable): Promise<GuideTurn>;
}
