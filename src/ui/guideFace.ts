/**
 * فوفو, on the start page.
 *
 * **Why he replaced the crystal.** The mark was a cut stone with a letter in it:
 * accurate about what the game does, and abstract. A four-year-old opening this
 * page does not meet a motif, they meet a character — and فوفو was already the
 * one who greets them, asks the questions and praises the answers, while the
 * page opened on a shape they never see again. Asked for as «مع صورة المساعد».
 *
 * The crystal was not lost: both guessing modes carry it in `menuIcons.ts`,
 * which is where it says what it is for.
 *
 * **The proportions are his, not an approximation.** Every measurement here is
 * `GuideCharacter`'s own, scaled from its `radius` to a 100-unit box — the eyes
 * at 0.28r set 0.37r apart, the brows 0.62 eye-radii above them, the blush
 * squashed to two thirds, the smile between 0.27r and 0.35r. A face that was
 * merely similar would be a second character, and the child would notice before
 * an adult did.
 *
 * **And he is saying something.** Two arcs leaving his mouth: the game is a
 * child learning to pronounce, so the mark is not a portrait but the thing
 * actually happening. Asked for as «معبرة ان اللعبة تعليم النطق».
 *
 * A letter used to ride out along those arcs. It went when the mark became an
 * app tile — «فوفو داخل أيقونة تطبيق» — because a tile has to stay legible at
 * the size of a real app icon, and three things inside one square is two too
 * many. The letters did not disappear from the page: four of the drifting motes
 * behind it are letters.
 */

const SVG = 'http://www.w3.org/2000/svg';

/** His radius in the 100-unit box. The rest is derived, as it is in the scene. */
const R = 27;
const CX = 44;
const CY = 50;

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

/** One eye: pupil, highlight, counter-glint — the three that make it alive. */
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

/**
 * Builds the face.
 *
 * Returns the `<svg>` itself: the round glow behind it belongs to the badge in
 * the stylesheet, which is where it was before and the one part of the old mark
 * worth keeping.
 */
export function createGuideFace(): SVGSVGElement {
  const svg = node('svg', {
    class: 'foufou',
    viewBox: '0 0 100 100',
    // Decorative: his name is not written anywhere on this page, and the app's
    // own name is spelled out underneath in two languages. A reader that
    // announced this would be reading the title a third time.
    'aria-hidden': 'true',
    focusable: 'false',
  });

  // His gradient, which is `GuideCharacter`'s own core and edge colours. A flat
  // fill made him a sticker; the light falling from the upper left is what makes
  // him read as a sphere. The id has to be unique in the document, and there is
  // exactly one of him on the page.
  const defs = node('defs', {});
  const gradient = node('radialGradient', {
    id: 'foufou-core',
    cx: '38%',
    cy: '32%',
    r: '72%',
  });
  gradient.append(
    node('stop', { offset: '0%', 'stop-color': '#fff6de' }),
    node('stop', { offset: '62%', 'stop-color': '#ffc46a' }),
    node('stop', { offset: '100%', 'stop-color': '#ff9c33' }),
  );
  defs.append(gradient);
  svg.append(defs);

  const bob = node('g', { class: 'foufou__bob' });

  bob.append(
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
    brow(-1),
    brow(1),
    eye(-1),
    eye(1),
    // The smile as a curve rather than an arc: a Bézier cannot be drawn upside
    // down by getting a sweep flag the wrong way round.
    node('path', {
      class: 'foufou__smile',
      d: `M ${at(CX - R * 0.3)} ${at(CY + R * 0.11)} Q ${at(CX)} ${at(CY + R * 0.42)} ${at(CX + R * 0.3)} ${at(CY + R * 0.11)}`,
    }),
  );

  // What he is saying. The arcs leave the mouth side, and the letter rides out
  // along them — the same two arcs the mode icons use for sound.
  const voice = node('g', {});
  voice.append(
    node('path', { class: 'foufou__wave', d: 'M 78 41 A 10 10 0 0 1 78 59' }),
    node('path', { class: 'foufou__wave foufou__wave--2', d: 'M 85 34 A 17 17 0 0 1 85 66' }),
  );

  svg.append(bob, voice);
  return svg;
}
