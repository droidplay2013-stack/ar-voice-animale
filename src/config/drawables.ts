/**
 * Everything the genie knows how to draw — data only.
 *
 * Both kinds go through the same path: `sampleText` rasterises the `glyph` to a
 * canvas and samples its opaque pixels, so a letter and an emoji are the same
 * problem to the dust. Adding a shape is one line here and needs no asset, no
 * model and no code change.
 *
 * Verified in the browser before this table was written: emoji rasterise to
 * 185-254 distinct sampled cells against 41-99 for letters — richer silhouettes
 * than the letters, not poorer.
 */
export type DrawableKind = 'letter' | 'shape';

export interface Drawable {
  /** Stable id, used in events and by the brain. */
  readonly id: string;
  /** What is rasterised and drawn in dust. */
  readonly glyph: string;
  /** What the genie and the buttons call it, in Arabic. */
  readonly name: string;
  readonly kind: DrawableKind;
  /**
   * Where a face is painted on a picture that has none of its own: the share of
   * the way down it. A star is one flat yellow, and read as unfinished.
   */
  readonly faceAt?: number;
  /**
   * The grammatical gender of `name`, which every sentence about it has to
   * agree with: «هذه نجمة» but «هذا قمر». Only shapes carry it — a letter is
   * always spoken of as «حرف», which is masculine whatever the letter is.
   */
  readonly gender?: 'masculine' | 'feminine';
  /**
   * How the child might ask for it out loud. Used when voice lands; the shape
   * of this mirrors `config/commands.ts` so the same matcher can serve both.
   *
   * The first entry is usually the letter's proper name, but `name` above is
   * what the guide says — spoken text is not a lookup table's first row.
   */
  readonly phrases: readonly string[];
}

/**
 * The Arabic alphabet, in its isolated form.
 *
 * Isolated, because a letter drawn on its own is what a child is being taught to
 * recognise — the joined forms belong to words, and `sampleText` would shape
 * them differently.
 */
const LETTERS: readonly (readonly [string, string, string, string[]])[] = [
  ['alif', 'ا', 'ألف', ['ألف', 'الف', 'أ']],
  ['baa', 'ب', 'باء', ['باء', 'با', 'ب']],
  ['taa', 'ت', 'تاء', ['تاء', 'تا', 'ت']],
  ['thaa', 'ث', 'ثاء', ['ثاء', 'ثا', 'ث']],
  ['jeem', 'ج', 'جيم', ['جيم', 'ج']],
  ['haa', 'ح', 'حاء', ['حاء', 'حا', 'ح']],
  ['khaa', 'خ', 'خاء', ['خاء', 'خا', 'خ']],
  ['daal', 'د', 'دال', ['دال', 'د']],
  ['thaal', 'ذ', 'ذال', ['ذال', 'ذ']],
  ['raa', 'ر', 'راء', ['راء', 'را', 'ر']],
  ['zay', 'ز', 'زاي', ['زاي', 'زين', 'ز']],
  ['seen', 'س', 'سين', ['سين', 'س']],
  ['sheen', 'ش', 'شين', ['شين', 'ش']],
  ['saad', 'ص', 'صاد', ['صاد', 'ص']],
  ['daad', 'ض', 'ضاد', ['ضاد', 'ض']],
  ['taa-heavy', 'ط', 'طاء', ['طاء', 'طا', 'ط']],
  ['zaa', 'ظ', 'ظاء', ['ظاء', 'ظا', 'ظ']],
  ['ayn', 'ع', 'عين', ['عين', 'ع']],
  ['ghayn', 'غ', 'غين', ['غين', 'غ']],
  ['faa', 'ف', 'فاء', ['فاء', 'فا', 'ف']],
  ['qaaf', 'ق', 'قاف', ['قاف', 'ق']],
  ['kaaf', 'ك', 'كاف', ['كاف', 'ك']],
  ['laam', 'ل', 'لام', ['لام', 'ل']],
  ['meem', 'م', 'ميم', ['ميم', 'م']],
  ['noon', 'ن', 'نون', ['نون', 'ن']],
  ['haa-soft', 'ه', 'هاء', ['هاء', 'ها', 'ه']],
  ['waw', 'و', 'واو', ['واو', 'و']],
  ['yaa', 'ي', 'ياء', ['ياء', 'يا', 'ي']],
];

/**
 * Things a child asks for by name, drawn from the system's own emoji font.
 *
 * The fourth column is the name's gender. It is data rather than a guess,
 * because nothing about a word's spelling reliably gives it: «قمر» and «شمس»
 * end alike and disagree.
 */
const SHAPES: readonly (readonly [string, string, string, 'masculine' | 'feminine', string[]])[] = [
  ['star', '⭐', 'نجمة', 'feminine', ['نجمة', 'نجمه', 'نجم']],
  ['moon', '🌜', 'قمر', 'masculine', ['قمر', 'هلال']],
  ['heart', '❤️', 'قلب', 'masculine', ['قلب']],
  ['house', '🏠', 'بيت', 'masculine', ['بيت', 'منزل']],
  ['tree', '🌳', 'شجرة', 'feminine', ['شجرة', 'شجره', 'شجر']],
  ['sun', '🌞', 'شمس', 'feminine', ['شمس']],
  ['flower', '🌸', 'وردة', 'feminine', ['وردة', 'ورده', 'زهرة', 'زهره']],
  ['fish', '🐟', 'سمكة', 'feminine', ['سمكة', 'سمكه', 'سمك']],
  ['cat', '🐱', 'قطة', 'feminine', ['قطة', 'قطه', 'بسة']],
  ['dog', '🐶', 'كلب', 'masculine', ['كلب', 'كلبي']],
  ['bird', '🐦', 'عصفور', 'masculine', ['عصفور', 'طير']],
  ['car', '🚗', 'سيارة', 'feminine', ['سيارة', 'سياره', 'عربية']],
];

/** Pictures of one flat colour, and how far down each one its face goes. */
const FACES: Readonly<Record<string, number>> = { star: 0.56, heart: 0.42 };

export const DRAWABLES: readonly Drawable[] = Object.freeze([
  ...LETTERS.map(([id, glyph, name, phrases]) => ({
    id,
    glyph,
    // The letter's **name**, not its shape: a child learning ج is learning to
    // call it "جيم". A guide that says "حرف ج" is naming the drawing rather
    // than the letter, which is the one thing the game exists to teach.
    name: `حرف ${name}`,
    kind: 'letter' as const,
    phrases,
  })),
  ...SHAPES.map(([id, glyph, name, gender, phrases]) => ({
    id,
    glyph,
    name,
    kind: 'shape' as const,
    ...(FACES[id] === undefined ? {} : { faceAt: FACES[id] }),
    gender,
    phrases,
  })),
]);

export function getDrawable(id: string): Drawable | undefined {
  return DRAWABLES.find((drawable) => drawable.id === id);
}

export function drawablesOfKind(kind: DrawableKind): readonly Drawable[] {
  return DRAWABLES.filter((drawable) => drawable.kind === kind);
}

/**
 * Resolves something the child said to a drawable. Used when voice lands, and
 * exercised now by tests so the table cannot rot before then.
 */
export function findDrawableByPhrase(spoken: string): Drawable | undefined {
  const normalized = spoken.trim();
  return DRAWABLES.find((drawable) => drawable.phrases.includes(normalized));
}
