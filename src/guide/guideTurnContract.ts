import { getDrawable, type Drawable } from '@/config/drawables';
import type { GuideExpression } from '@/fx/GuideCharacter';
import type { GuideTurn } from './GuideBrain';

/**
 * The border between a language model and the game.
 *
 * Everything a model returns arrives here as `unknown` and leaves as either a
 * `GuideTurn` built from the game's own tables or nothing at all. There is no
 * third outcome and no path that carries model text through to something that
 * acts on it.
 *
 * **The glyph never comes from the model.** It picks an *id*; the id is looked
 * up in `DRAWABLES`; the glyph comes from there. So the worst a compromised or
 * confused model can do to the drawing is name a letter the child did not ask
 * for — it cannot put arbitrary text in front of a child, and it cannot reach
 * anything that is not already in the table. That is what `docs/AI.md` means by
 * "model output is data, never code", made structural rather than promised.
 */

/**
 * A spoken line is capped rather than rejected for length.
 *
 * Long enough for a sentence a child will sit through, short enough that a
 * runaway generation cannot push the buttons off the screen. The genie's own
 * reading clock is driven by line length, so this also bounds how long the
 * child waits before they may choose again.
 */
export const MAX_LINE_LENGTH = 140;

/** As many choices as fit in front of a child without becoming a wall. */
export const MAX_OFFER = 8;

const EXPRESSIONS: readonly GuideExpression[] = ['happy', 'asking', 'excited', 'thinking'];

/** What the proxy is asked to return. Names are short because they cost tokens. */
export interface GuideTurnWire {
  readonly line?: unknown;
  readonly expression?: unknown;
  /** The id of a drawable, never a glyph. */
  readonly draw?: unknown;
  readonly offer?: unknown;
}

/**
 * Validates one model turn, or gives up on the whole thing.
 *
 * Strict where a field *acts* and forgiving where it only decorates:
 *
 *  - `line` — required. Trimmed, stripped of control characters, capped. Empty
 *    after that means the genie has nothing to say, which is a failure.
 *  - `draw` — must resolve to a known drawable. An unknown id rejects the
 *    entire turn: drawing the wrong letter while praising the right one teaches
 *    a child something false, which is worse than a plain scripted reply.
 *  - `offer` — unknown ids are dropped rather than fatal, because a half-usable
 *    set of buttons still lets the child play. An offer that empties out is
 *    treated as absent, and the previous one stays up.
 *  - `expression` — a bad value falls back to `happy`. It changes two dots and
 *    a mouth curve; throwing away a good sentence over it would be silly.
 */
export function parseGuideTurn(raw: unknown): GuideTurn | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const wire = raw as GuideTurnWire;

  const line = cleanLine(wire.line);
  if (!line) return undefined;

  let draw: Drawable | undefined;
  if (wire.draw !== undefined && wire.draw !== null) {
    if (typeof wire.draw !== 'string') return undefined;
    draw = getDrawable(wire.draw);
    if (!draw) return undefined;
  }

  const offer = cleanOffer(wire.offer);
  const expression = EXPRESSIONS.includes(wire.expression as GuideExpression)
    ? (wire.expression as GuideExpression)
    : 'happy';

  // Built one field at a time rather than spread from the wire object, so a
  // model that invents extra keys cannot smuggle them into the game's data.
  return {
    line,
    expression,
    ...(draw ? { draw } : {}),
    ...(offer ? { offer } : {}),
  };
}

function cleanLine(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  // Everything in Unicode's "other" category: control codes, and also the
  // *format* characters — the bidirectional overrides that can make a line of
  // Arabic render as something other than what it says. A property escape says
  // that in one expression, and puts no control characters in this source file.
  const stripped = value.replace(/\p{C}/gu, ' ');
  const collapsed = stripped.replace(/\s+/g, ' ').trim();
  if (!collapsed) return undefined;
  return collapsed.length > MAX_LINE_LENGTH ? collapsed.slice(0, MAX_LINE_LENGTH).trim() : collapsed;
}

function cleanOffer(value: unknown): readonly Drawable[] | undefined {
  if (!Array.isArray(value)) return undefined;

  const chosen: Drawable[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (chosen.length >= MAX_OFFER) break;
    if (typeof entry !== 'string' || seen.has(entry)) continue;
    const drawable = getDrawable(entry);
    if (!drawable) continue;
    seen.add(entry);
    chosen.push(drawable);
  }
  return chosen.length > 0 ? chosen : undefined;
}
