import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBrandMark } from './brandMark';

/**
 * The mark at the top of the start page.
 *
 * It is a drawing, so most of what matters about it cannot be asserted — these
 * hold the handful of things that have gone wrong in marks before: an emoji
 * that renders differently per device, an SVG built in the HTML namespace that
 * silently draws nothing, a decorative image that a screen reader reads aloud,
 * and a stylesheet selector that quietly stops matching.
 */
describe('the start page mark', () => {
  it('is drawn in the SVG namespace, not the HTML one', () => {
    // `document.createElement('svg')` succeeds and produces an element that
    // renders as nothing at all. It is the one way to get a blank badge with
    // no error anywhere, and it looks exactly like a broken build.
    const mark = createBrandMark();

    expect(mark.namespaceURI).toBe('http://www.w3.org/2000/svg');
    for (const child of mark.children) {
      expect(child.namespaceURI).toBe('http://www.w3.org/2000/svg');
    }
  });

  it('says nothing to a screen reader', () => {
    // The app's name is spelled out underneath it in two languages. A mark that
    // announced itself too would have a child's reader say the title three
    // times before reaching the first button.
    expect(createBrandMark().getAttribute('aria-hidden')).toBe('true');
  });

  it('carries an Arabic letter, which is what the game is about', () => {
    const letter = createBrandMark().querySelector('.brand__letter');

    expect(letter?.textContent).toBe('ع');
  });

  it('fades the far arc by a class, not by its position', () => {
    // The first version faded `nth-of-type(3)` and `(5)`, which are the near
    // arcs — off by one, and silently wrong again on any reorder.
    const mark = createBrandMark();
    const waves = [...mark.querySelectorAll('.brand__wave')];
    const far = waves.filter((wave) => wave.classList.contains('brand__wave--far'));

    // Two sides, a near arc and a far one on each.
    expect(waves).toHaveLength(4);
    expect(far).toHaveLength(2);
  });

  it('is styled by every class it draws', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');
    const mark = createBrandMark();

    const classes = new Set<string>();
    for (const node of [mark, ...mark.querySelectorAll('*')]) {
      for (const name of node.getAttribute('class')?.split(/\s+/) ?? []) classes.add(name);
    }

    // An unstyled path in an SVG is a black shape on a dark page, which is
    // invisible rather than wrong — so nothing complains and the mark just
    // quietly loses a piece.
    //
    // Matched as a whole selector token, not as a substring: a plain
    // `includes('.brand__facet')` is satisfied by `.brand__facet-UNUSED`, so
    // the first version of this test passed while the rule it was guarding had
    // been renamed out from under it.
    const unstyled = [...classes].filter(
      (name) => !new RegExp(`\\.${name}(?![\\w-])`).test(css),
    );

    expect(unstyled).toEqual([]);
  });
});
