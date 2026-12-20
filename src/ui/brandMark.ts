/**
 * The mark at the top of the start page.
 *
 * **Why it stopped being an emoji.** It was 🔮 — chosen after 🧞 rendered as a
 * blue bottle-genie that looks nothing like فوفو, and 🪄 drew an empty box on
 * the first machine it was tried on. A crystal ball was the least wrong of the
 * three, but it is a fortune-teller's prop: it says nothing about letters, says
 * nothing about a voice, and every emoji font draws it differently, so the
 * app's face changed between the phone and the laptop.
 *
 * **What it is now.** The game's whole loop in one shape: a child says a letter
 * and it arrives in the room as a cut stone. So the mark is a crystal with an
 * Arabic letter inside it, and the voice reaching it from both sides.
 *
 * «ع» rather than «أ». Alif is the first letter and the obvious choice, but as
 * a glyph it is a bare vertical stroke — inside a gem at 62 px it reads as a
 * scratch. «ع» is unmistakably Arabic, has no Latin lookalike, and fills a
 * round space. It is also not a letter any one chapter owns, so the mark says
 * "Arabic letters" rather than "the dog".
 *
 * Drawn rather than written: an SVG is the same on every device, scales to the
 * tab icon, and takes its colour from the page through `currentColor`.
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

/** The crystal's outline: a six-sided stone, widest across the middle. */
const CRYSTAL = 'M28 5 L46 15 L46 33 L28 43 L10 33 L10 15 Z';

/**
 * The facet catching the light, on the upper left.
 *
 * A gem is read from its facets, but the usual girdle lines run straight across
 * the middle — which is exactly where the letter sits, and a line through a
 * glyph is a line through a glyph. This one is a face rather than a stroke, and
 * it stays above the letter.
 */
const FACET = 'M28 5 L10 15 L10 24 L28 14 Z';

/**
 * Voice, from both sides. Symmetric because symmetry survives being small.
 *
 * `far` is carried on the path rather than left to `nth-of-type` in the
 * stylesheet: the first attempt faded by position, picked the near arcs by
 * being off by one, and would have silently picked the wrong pair again the
 * moment anything was reordered.
 */
const WAVES: readonly { readonly d: string; readonly far: boolean }[] = [
  { d: 'M48.5 19.5 A5.5 5.5 0 0 1 48.5 28.5', far: false },
  { d: 'M52 16 A9.5 9.5 0 0 1 52 32', far: true },
  { d: 'M7.5 19.5 A5.5 5.5 0 0 0 7.5 28.5', far: false },
  { d: 'M4 16 A9.5 9.5 0 0 0 4 32', far: true },
];

/**
 * Builds the mark.
 *
 * Returns the `<svg>` itself rather than a wrapper: the badge — the round glow
 * behind it — is the stylesheet's business, and was the one part of the old
 * mark worth keeping.
 */
export function createBrandMark(): SVGSVGElement {
  const svg = node('svg', {
    class: 'brand',
    viewBox: '0 0 56 48',
    // Decorative: the name is spelled out underneath it in two languages, so a
    // screen reader that announced this too would read the app's title three
    // times before reaching the first button.
    'aria-hidden': 'true',
    focusable: 'false',
  });

  svg.append(
    node('path', { class: 'brand__crystal', d: CRYSTAL }),
    node('path', { class: 'brand__facet', d: FACET }),
    ...WAVES.map((wave) =>
      node('path', {
        class: wave.far ? 'brand__wave brand__wave--far' : 'brand__wave',
        d: wave.d,
      }),
    ),
  );

  const letter = node('text', {
    class: 'brand__letter',
    x: '28',
    y: '27',
    'text-anchor': 'middle',
    'dominant-baseline': 'central',
  });
  letter.textContent = 'ع';
  svg.append(letter);

  return svg;
}
