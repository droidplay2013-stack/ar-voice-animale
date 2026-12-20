/**
 * The mode icons, drawn.
 *
 * **Why they stopped being emoji.** Every badge on the start page was an emoji —
 * ✨ أ A 🐶 🎶 ⭐ — which is three different problems at once. An emoji is drawn
 * by the font, so the app's face changed between the phone and the laptop and
 * nobody could design around it; 🐶 and 🎶 arrive as full-colour cartoons that
 * belong to no palette, next to two bare letterforms that belong to this one;
 * and a mode about Arabic letters was represented by a Latin «A» on one row and
 * a dog sticker on the next. The page read as assembled, which is the word the
 * mark had already earned before it was redrawn.
 *
 * These are one set: a 24-unit box, two-unit strokes, round joins, and
 * `currentColor` throughout, so the tint on the badge colours the drawing. The
 * two letter modes carry the same crystal as the app's own mark, which is what
 * says they are the same kind of thing — a letter arriving as a stone — and
 * what separates them from the dog and the music.
 */

const SVG = 'http://www.w3.org/2000/svg';

function node<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

function icon(children: readonly SVGElement[]): SVGSVGElement {
  const svg = node('svg', {
    class: 'ico',
    viewBox: '0 0 24 24',
    // Decorative: every row has its name in words beside it, so a reader that
    // announced the picture too would say each entry twice.
    'aria-hidden': 'true',
    focusable: 'false',
  });
  svg.append(...children);
  return svg;
}

/** The crystal the app's own mark uses, at icon scale. */
const CRYSTAL = 'M12 2.5 L20 7 L20 16 L12 20.5 L4 16 L4 7 Z';

/** A letter inside that crystal — what the two guessing modes are. */
function letterInStone(glyph: string): SVGSVGElement {
  const text = node('text', {
    class: 'ico__glyph',
    x: '12',
    y: '12.4',
    'text-anchor': 'middle',
    'dominant-baseline': 'central',
  });
  text.textContent = glyph;
  return icon([node('path', { class: 'ico__stroke', d: CRYSTAL }), text]);
}

/**
 * «ارسم لي» — the dust, which is what the mode actually is.
 *
 * A four-point sparkle rather than a wand: the child does not hold anything,
 * they say a word and dust gathers into a shape. One large and two small, which
 * is what makes a sparkle read as scattered rather than as a compass rose.
 */
function dust(): SVGSVGElement {
  return icon([
    node('path', {
      class: 'ico__fill',
      d: 'M10 2.5 C10.6 7 13 9.4 17.5 10 C13 10.6 10.6 13 10 17.5 C9.4 13 7 10.6 2.5 10 C7 9.4 9.4 7 10 2.5 Z',
    }),
    node('path', {
      class: 'ico__fill',
      d: 'M18 13.5 C18.3 15.7 19.3 16.7 21.5 17 C19.3 17.3 18.3 18.3 18 20.5 C17.7 18.3 16.7 17.3 14.5 17 C16.7 16.7 17.7 15.7 18 13.5 Z',
    }),
  ]);
}

/**
 * «العب مع الكلب» — a head, with the ears doing the work.
 *
 * At this size a whole dog is a grey smudge. The ears are the one part that
 * cannot be mistaken for another animal, so they are drawn long and the rest is
 * kept to a jaw and three dots.
 */
function dog(): SVGSVGElement {
  return icon([
    node('path', {
      class: 'ico__stroke',
      d: 'M6.5 4 C5 4 4.5 5.8 4.5 7.5 L4.5 12.5 C4.5 16.6 7.9 20 12 20 C16.1 20 19.5 16.6 19.5 12.5 L19.5 7.5 C19.5 5.8 19 4 17.5 4 C16 4 15.2 5.6 14.8 7.2 L9.2 7.2 C8.8 5.6 8 4 6.5 4 Z',
    }),
    node('circle', { class: 'ico__fill', cx: '9.4', cy: '12', r: '1.05' }),
    node('circle', { class: 'ico__fill', cx: '14.6', cy: '12', r: '1.05' }),
    node('path', { class: 'ico__stroke', d: 'M12 15 L12 16.4' }),
  ]);
}

/**
 * «حفلة الموسيقى» — a note, and the sound leaving it.
 *
 * The two arcs are the brand mark's own, which is the point: the voice arriving
 * at the stone and the music leaving the note are the same drawing.
 */
function music(): SVGSVGElement {
  return icon([
    node('path', { class: 'ico__stroke', d: 'M9 17.5 L9 5.2 L16 3.5 L16 7' }),
    node('circle', { class: 'ico__fill', cx: '6.6', cy: '17.6', r: '2.6' }),
    node('path', { class: 'ico__stroke ico__quiet', d: 'M18.5 11 A4 4 0 0 1 18.5 17' }),
    node('path', { class: 'ico__stroke ico__quiet', d: 'M21 9 A7 7 0 0 1 21 19' }),
  ]);
}

/** «المهمّات» — a star, outlined rather than filled, because it is not built. */
function missions(): SVGSVGElement {
  return icon([
    node('path', {
      class: 'ico__stroke',
      d: 'M12 3 L14.6 9.1 L21 9.7 L16.2 14.1 L17.6 20.5 L12 17.2 L6.4 20.5 L7.8 14.1 L3 9.7 L9.4 9.1 Z',
    }),
  ]);
}

/**
 * The drawing for a mode, by the key `MENU_ENTRIES` carries.
 *
 * A mode with no drawing is a programming error rather than something to paper
 * over at runtime — an empty badge is a hole in the page — so this throws rather
 * than returning an empty box. `menuIcons.test.ts` holds that every entry on the
 * page has one, which is where that error is actually caught.
 */
export function createModeIcon(mode: string): SVGSVGElement {
  switch (mode) {
    case 'studio':
      return dust();
    case 'arabic':
      return letterInStone('أ');
    case 'english':
      return letterInStone('A');
    case 'dog':
      return dog();
    case 'music':
      return music();
    case 'missions':
      return missions();
    default:
      throw new Error(`no icon drawn for mode '${mode}'`);
  }
}
