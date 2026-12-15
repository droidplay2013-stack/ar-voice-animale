import { DRAWABLES, drawablesOfKind, type Drawable } from '@/config/drawables';
import { GUIDE_LINES, templatesFor, type GuideLineBank } from '@/config/guideLines';
import type { GuideBrain, GuideTurn } from './GuideBrain';

export interface ScriptedGuideBrainOptions {
  /** How many things to put in front of the child at once. */
  readonly offerSize?: number;
  /** Injectable for tests; defaults to `Math.random`. */
  readonly random?: () => number;
  /** What it may say. Injectable so a harvest can be tried without a rebuild. */
  readonly lines?: GuideLineBank;
}

/**
 * The genie's mind, written down rather than inferred.
 *
 * Offline, instant and free — and because it implements the same contract a
 * model would, it is not a placeholder to be thrown away: it stays as the
 * fallback for every moment the network is missing, slow or wrong. That is the
 * same arrangement `docs/AI.md` sets out for command parsing, and the reason
 * the game is never a hostage to a service.
 *
 * The lines vary deliberately. A guide that says the same sentence every time
 * stops being a character after about the third turn.
 */
export class ScriptedGuideBrain implements GuideBrain {
  readonly id = 'scripted';

  private readonly offerSize: number;
  private readonly random: () => number;
  private readonly lines: GuideLineBank;
  /** Already drawn this session, so the offer keeps moving on. */
  private readonly drawn = new Set<string>();

  constructor(options: ScriptedGuideBrainOptions = {}) {
    this.offerSize = options.offerSize ?? 6;
    this.random = options.random ?? Math.random;
    this.lines = options.lines ?? GUIDE_LINES;
  }

  greet(): Promise<GuideTurn> {
    return Promise.resolve({
      line: this.pick(this.lines.greetings),
      expression: 'happy',
      offer: this.nextOffer(),
    });
  }

  respondTo(choice: Drawable): Promise<GuideTurn> {
    this.drawn.add(choice.id);
    return Promise.resolve({
      line: this.praiseFor(choice),
      expression: 'excited',
      draw: choice,
      offer: this.nextOffer(),
    });
  }

  /**
   * Something to say about this particular thing, or a template if there is
   * nothing better.
   *
   * A line written for one letter always beats a template, which is why the
   * bank is consulted first — but a bank with holes in it is fine, and that is
   * what lets it be filled a few letters at a time.
   */
  private praiseFor(choice: Drawable): string {
    // `Object.hasOwn`, not a plain read: `replies` is keyed by ids that come
    // from data, and a plain read finds `constructor` and `toString` on any
    // object literal. Nothing in `DRAWABLES` is named either of those, so this
    // is a trap rather than a live fault — but it is a one-line trap to close
    // and an unpleasant one to debug if an id is ever added carelessly.
    const specific = Object.hasOwn(this.lines.replies, choice.id)
      ? this.lines.replies[choice.id]
      : undefined;
    const pool =
      specific && specific.length > 0
        ? specific
        : templatesFor(choice, this.lines);
    return this.pick(pool).replace('{name}', choice.name);
  }

  /**
   * A fresh handful, mixing letters and shapes and preferring things not yet
   * drawn — a child who keeps seeing the same six options stops looking.
   */
  private nextOffer(): readonly Drawable[] {
    const letters = this.shuffle(drawablesOfKind('letter'));
    const shapes = this.shuffle(drawablesOfKind('shape'));
    const wanted = Math.min(this.offerSize, DRAWABLES.length);
    const shapeCount = Math.max(1, Math.round(wanted / 3));

    const chosen = [
      ...this.preferUnseen(letters, wanted - shapeCount),
      ...this.preferUnseen(shapes, shapeCount),
    ];
    return this.shuffle(chosen);
  }

  private preferUnseen(pool: readonly Drawable[], count: number): Drawable[] {
    const unseen = pool.filter((drawable) => !this.drawn.has(drawable.id));
    // Once everything has been drawn the whole pool comes back rather than the
    // offer running dry.
    const source = unseen.length >= count ? unseen : pool;
    return source.slice(0, count);
  }

  private shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
    }
    return copy;
  }

  private pick(lines: readonly string[]): string {
    return lines[Math.floor(this.random() * lines.length)] as string;
  }
}
