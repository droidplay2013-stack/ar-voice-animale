/**
 * فوفو, floating at the top of the start page.
 *
 * **No frame.** He has been a crystal, a cut gem, a face on a glowing disc and a
 * face in an app tile, and none of them held. The tile was the clearest failure
 * of the four: an icon is a thing sitting still in a grid, and he is never still
 * — in the scene he hovers, turns to follow the child, and throws sparkles.
 * Boxing him said the opposite of everything else on the page. Asked for as
 * «اجعل المساعد بلا ايقونة، اجعله كانه عائم».
 *
 * So the drawing is the scene's own composition instead: he floats, his dust
 * turns around him, and a few letters drift with it.
 *
 * **The proportions are his, not an approximation.** Every measurement is
 * `GuideCharacter`'s own, scaled from its `radius` — the eyes at 0.28r set 0.37r
 * apart, the brows 0.62 eye-radii above them, the blush squashed to two thirds,
 * the smile between 0.27r and 0.35r. A face that was merely similar would be a
 * second character, and the child would notice before an adult did.
 *
 * **He has two faces and swaps between them.** Open-eyed most of the time, and
 * every so often a happy squint — eyes closing into upward arcs, the one
 * expression that reads as delight rather than as sleep. Asked for as «يعطي
 * تعبيرات مبهجة». Both are drawn and cross-faded, because an arc made by
 * squashing a circle is a blink, not a smile.
 *
 * The crystal that used to be the mark was not lost: both guessing modes carry
 * it in `menuIcons.ts`, which is where it says what it is for.
 */

const SVG = 'http://www.w3.org/2000/svg';

/** His radius in the box. Everything else is derived, as it is in the scene. */
const R = 26;
const CX = 70;
const CY = 58;

const EYE_R = R * 0.28;
const EYE_X = R * 0.37;
const EYE_Y = CY - R * 0.07;
const BLUSH_X = EYE_X + EYE_R * 0.72;

function node<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

const at = (value: number): string => value.toFixed(2);

/** One open eye: pupil, highlight, counter-glint — the three that make it alive. */
function eye(side: -1 | 1): SVGGElement {
  const x = CX + side * EYE_X;
  const group = node('g', { class: 'foufou__eye' });

  group.append(
    node('circle', { class: 'foufou__ink', cx: at(x), cy: at(EYE_Y), r: at(EYE_R) }),
    // Up and to the outside, as in the scene: the highlight is the difference
    // between a painted dot and an eye that is looking at you.
    node('circle', {
      class: 'foufou__shine',
      cx: at(x - EYE_R * 0.28),
      cy: at(EYE_Y - EYE_R * 0.34),
      r: at(EYE_R * 0.38),
    }),
    node('circle', {
      class: 'foufou__shine',
      cx: at(x + EYE_R * 0.36),
      cy: at(EYE_Y + EYE_R * 0.28),
      r: at(EYE_R * 0.17),
    }),
  );

  // The blink scales about the eye's own centre, not the box's.
  group.style.setProperty('transform-origin', `${at(x)}px ${at(EYE_Y)}px`);
  return group;
}

/** A brow, just above its eye, where the expression actually lives. */
function brow(side: -1 | 1): SVGPathElement {
  const x = CX + side * EYE_X;
  const y = EYE_Y - EYE_R * 1.24;
  return node('path', {
    class: 'foufou__line',
    d: `M ${at(x - EYE_R * 0.9)} ${at(y + EYE_R * 0.3)} Q ${at(x)} ${at(y - EYE_R * 0.34)} ${at(x + EYE_R * 0.9)} ${at(y + EYE_R * 0.3)}`,
  });
}

/** The happy squint: an eye closed upward. Delight, where a flat line is sleep. */
function squint(side: -1 | 1): SVGPathElement {
  const x = CX + side * EYE_X;
  return node('path', {
    class: 'foufou__line',
    d: `M ${at(x - EYE_R)} ${at(EYE_Y + EYE_R * 0.42)} Q ${at(x)} ${at(EYE_Y - EYE_R * 0.78)} ${at(x + EYE_R)} ${at(EYE_Y + EYE_R * 0.42)}`,
  });
}

/**
 * His dust, turning around him.
 *
 * Eight specks spread over the radii the scene scatters them across, each
 * twinkling on its own timing so they never pulse together. Drawn as four-point
 * sparkles rather than dots: a dot is a particle, a sparkle is magic, and at
 * this size the whole difference is in those four points.
 */
const DUST: readonly { readonly x: number; readonly y: number; readonly r: number }[] = [
  { x: 115, y: 42, r: 3.2 },
  { x: 86, y: 15, r: 2.1 },
  { x: 36, y: 25, r: 3 },
  { x: 25, y: 74, r: 2.3 },
  { x: 54, y: 103, r: 2.8 },
  { x: 101, y: 95, r: 2 },
  { x: 96, y: 33, r: 1.7 },
  { x: 35, y: 52, r: 1.8 },
];

/** A four-point sparkle: dust that reads as magic rather than as dirt. */
function sparkle(x: number, y: number, r: number, index: number): SVGPathElement {
  const a = r * 3.1;
  const k = r * 0.32;
  return node('path', {
    class: `foufou__spark foufou__spark--${index + 1}`,
    d:
      `M ${at(x)} ${at(y - a)} ` +
      `Q ${at(x + k)} ${at(y - k)} ${at(x + a)} ${at(y)} ` +
      `Q ${at(x + k)} ${at(y + k)} ${at(x)} ${at(y + a)} ` +
      `Q ${at(x - k)} ${at(y + k)} ${at(x - a)} ${at(y)} ` +
      `Q ${at(x - k)} ${at(y - k)} ${at(x)} ${at(y - a)} Z`,
  });
}

/**
 * The letters drifting with the dust.
 *
 * Three, not more. This is the app's mark, and a mark with an alphabet around it
 * is a poster. These three open the Arabic quiz, so a child who has played will
 * recognise them rather than read them as ornament.
 */
const LETTERS: readonly { readonly glyph: string; readonly x: number; readonly y: number }[] = [
  { glyph: 'أ', x: 54, y: 17 },
  { glyph: 'ب', x: 30, y: 94 },
  { glyph: 'م', x: 117, y: 70 },
];

/**
 * Builds him.
 *
 * Returns the `<svg>` itself. There is nothing behind it any more — no disc, no
 * tile — so the stylesheet's only job out here is size.
 */
export function createGuideFace(): SVGSVGElement {
  const svg = node('svg', {
    class: 'foufou',
    viewBox: '0 0 140 118',
    // Decorative: his name is not written anywhere on this page, and the app's
    // own name is spelled out underneath it in two languages. A reader that
    // announced this would be reading the title a third time.
    'aria-hidden': 'true',
    focusable: 'false',
  });

  // His gradient: `GuideCharacter`'s own core and edge colours. A flat fill made
  // him a sticker; light falling from the upper left is what makes him a sphere.
  const defs = node('defs', {});
  const gradient = node('radialGradient', { id: 'foufou-core', cx: '38%', cy: '32%', r: '72%' });
  gradient.append(
    node('stop', { offset: '0%', 'stop-color': '#fff6de' }),
    node('stop', { offset: '62%', 'stop-color': '#ffc46a' }),
    node('stop', { offset: '100%', 'stop-color': '#ff9c33' }),
  );
  defs.append(gradient);
  svg.append(defs);

  // The dust and the letters drift on their own timing, so they sit outside the
  // float — inside it they would ride his bob and the whole picture would move
  // as one piece, which is a drawing being animated rather than a genie hovering.
  const aura = node('g', { class: 'foufou__aura' });
  DUST.forEach((speck, i) => aura.append(sparkle(speck.x, speck.y, speck.r, i)));
  LETTERS.forEach((entry, i) => {
    const text = node('text', {
      class: `foufou__letter foufou__letter--${i + 1}`,
      x: at(entry.x),
      y: at(entry.y),
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
    });
    text.textContent = entry.glyph;
    aura.append(text);
  });
  svg.append(aura);

  const float = node('g', { class: 'foufou__float' });

  float.append(
    // The halo, at 1.5r as in the scene, behind everything.
    node('circle', { class: 'foufou__halo', cx: at(CX), cy: at(CY), r: at(R * 1.5) }),
    node('circle', { class: 'foufou__core', cx: at(CX), cy: at(CY), r: at(R) }),
    node('ellipse', {
      class: 'foufou__blush',
      cx: at(CX - BLUSH_X),
      cy: at(CY + R * 0.16),
      rx: at(EYE_R * 0.62),
      ry: at(EYE_R * 0.62 * 0.66),
    }),
    node('ellipse', {
      class: 'foufou__blush',
      cx: at(CX + BLUSH_X),
      cy: at(CY + R * 0.16),
      rx: at(EYE_R * 0.62),
      ry: at(EYE_R * 0.62 * 0.66),
    }),
  );

  // Face one: open, which is most of the time.
  const open = node('g', { class: 'foufou__open' });
  open.append(brow(-1), brow(1), eye(-1), eye(1));

  // Face two: the happy squint.
  const happy = node('g', { class: 'foufou__happy' });
  happy.append(squint(-1), squint(1));

  float.append(
    open,
    happy,
    // The smile as a curve rather than an arc: a Bézier cannot come out upside
    // down from a sweep flag set the wrong way round.
    node('path', {
      class: 'foufou__smile',
      d: `M ${at(CX - R * 0.3)} ${at(CY + R * 0.11)} Q ${at(CX)} ${at(CY + R * 0.42)} ${at(CX + R * 0.3)} ${at(CY + R * 0.11)}`,
    }),
  );

  svg.append(float);
  return svg;
}
