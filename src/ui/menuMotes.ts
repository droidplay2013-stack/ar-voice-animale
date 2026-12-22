import { ARABIC_LETTERS } from '@/config/arabic';
import { ENGLISH_LETTERS } from '@/config/english';
import { drawablesOfKind } from '@/config/drawables';

/** One drifting speck: what it is, and the column and pace it has. */
export interface Mote {
  /** The character it carries, or undefined for a plain speck of dust. */
  readonly glyph: string | undefined;
  /** Arabic letter, English letter, a shape from the studio, or dust. */
  readonly kind: 'arabic' | 'english' | 'shape' | 'dust';
  /** Percent across the page. */
  readonly left: number;
  /** Seconds to cross it. */
  readonly seconds: number;
  /** Seconds before it first appears. */
  readonly delay: number;
  /** How far it wanders sideways, in pixels, signed. */
  readonly drift: number;
  /** rem for a character, px for a speck. */
  readonly size: number;
}

/**
 * The field of characters drifting behind the start page.
 *
 * **Built from the game's own tables, not a hand-written list.** It was a
 * hand-written list: twenty-two entries, with nine Arabic letters picked by
 * eye, and twenty-two near-identical CSS rules beside it differing only in a
 * column, a duration, a delay and a drift. Two kinds of data, in two files,
 * neither of them a stylesheet's business.
 *
 * Now the letters are the letters the game teaches — the Arabic alphabet it
 * quizzes and the ten English letters it has recorded — and the shapes are the
 * studio's own drawables. Asked for as «اجعل الحروف العائمة اكثر كثافة عربي
 * وانجليزي واشكال كما في اللعبة». A child who recognises ب from the quiz sees
 * it here; nothing drifts past that the game cannot actually draw.
 *
 * **Dust is still a fifth of it.** Characters alone would be an alphabet chart
 * floating behind the page, and the dust is what the whole project is about
 * before it has been asked to be anything.
 */

/** How many specks are in the air. */
const COUNT = 34;

/** Of those, the share that carries no character at all. */
const DUST_IN = 5;

/**
 * Column, pace, delay and drift for speck `i`.
 *
 * Deterministic and spread by construction rather than random: the random
 * version put three letters in the right-hand third on the first reload, and a
 * page that is sometimes lopsided is worse than one that never is.
 *
 * The three multipliers are co-prime with `COUNT`, so each sequence walks the
 * whole range before it repeats and no two of them come back into step — which
 * is what stops the field looking like a counter.
 */
function placement(i: number): { left: number; seconds: number; delay: number; drift: number } {
  return {
    // A golden-ratio walk across the page: every new speck lands in the widest
    // gap left by the ones before it, at any count.
    left: Number(((i * 61.803) % 97).toFixed(2)) + 1.5,
    // Twelve to twenty-three seconds. Two speeds in the field rather than one:
    // a few that cross while you read a line, and the slow ones behind them.
    seconds: 12 + ((i * 7) % 12),
    delay: Number((((i * 13) % COUNT) * 1.15).toFixed(2)),
    drift: ((i * 11) % 9) * 4 - 16 + (i % 2 === 0 ? 6 : -6),
  };
}

/** What speck `i` carries. */
function cargo(i: number): { glyph: string | undefined; kind: Mote['kind'] } {
  if (i % DUST_IN === 0) return { glyph: undefined, kind: 'dust' };

  const arabic = ARABIC_LETTERS.map((entry) => entry.letter);
  const english = ENGLISH_LETTERS.map((entry) => entry.letter);
  const shapes = drawablesOfKind('shape').map((entry) => entry.glyph);

  // Three characters in four, and among those: Arabic most often, because it
  // is the language the game is in; then a shape, which is the one cargo a
  // child who cannot read either alphabet still recognises; then English.
  const turn = i % 4;
  if (turn === 1 || turn === 2) {
    return { glyph: arabic[(i * 3) % arabic.length] as string, kind: 'arabic' };
  }
  if (turn === 3) return { glyph: shapes[(i * 5) % shapes.length] as string, kind: 'shape' };
  return { glyph: english[(i * 7) % english.length] as string, kind: 'english' };
}

export const MENU_MOTES: readonly Mote[] = Object.freeze(
  Array.from({ length: COUNT }, (_, i) => {
    const { glyph, kind } = cargo(i);
    const place = placement(i);
    return Object.freeze({
      glyph,
      kind,
      ...place,
      // Characters are sized in rem and read at a glance; dust is a few pixels.
      // Shapes run smaller than letters: an emoji is a full-colour picture and
      // at a letter's size it stops being background and starts competing with
      // the buttons.
      size: kind === 'dust' ? 3 + (i % 4) : kind === 'shape' ? 1.05 : 1.2 + (i % 3) * 0.22,
    });
  }),
);
