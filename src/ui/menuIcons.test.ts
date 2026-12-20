import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MENU_ENTRIES } from './screens/MenuScreen';
import { createModeIcon } from './menuIcons';

/**
 * The drawn mode icons.
 *
 * The drawings themselves cannot be asserted — whether a dog reads as a dog is
 * a question for eyes. These hold the things that have gone wrong in icons on
 * this page before: an emoji set that rendered differently per device, an SVG
 * built in the wrong namespace that draws nothing at all, and a badge left empty
 * because the mode it was asked for had no case in the switch.
 */
describe('the mode icons', () => {
  it('draws one for every entry on the page', () => {
    // The gap this closes is a hole in the page: a row with its name and its
    // tint and nothing in the badge. `createModeIcon` throws rather than
    // returning a blank, and this is where that throw is meant to be caught.
    for (const entry of MENU_ENTRIES) {
      expect(() => createModeIcon(entry.mode)).not.toThrow();
    }
  });

  it('refuses a mode it has no drawing for', () => {
    expect(() => createModeIcon('nothing-like-this')).toThrow(/no icon drawn/);
  });

  it('is drawn in the SVG namespace, not the HTML one', () => {
    // `document.createElement('svg')` succeeds and renders as nothing, with no
    // error anywhere. It looks exactly like a broken build.
    for (const entry of MENU_ENTRIES) {
      const svg = createModeIcon(entry.mode);
      expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg');
      for (const child of svg.children) {
        expect(child.namespaceURI).toBe('http://www.w3.org/2000/svg');
      }
    }
  });

  it('says nothing to a screen reader', () => {
    // Every row has its name in words beside it. An icon that announced itself
    // too would have each entry read out twice.
    for (const entry of MENU_ENTRIES) {
      expect(createModeIcon(entry.mode).getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('is styled by every class it draws', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');

    const classes = new Set<string>();
    for (const entry of MENU_ENTRIES) {
      const svg = createModeIcon(entry.mode);
      for (const element of [svg, ...svg.querySelectorAll('*')]) {
        for (const name of element.getAttribute('class')?.split(/\s+/) ?? []) classes.add(name);
      }
    }

    // An unstyled path is a black shape on a dark page: invisible rather than
    // wrong, so nothing complains and the icon quietly loses a piece. Matched
    // as a whole selector token — a bare `includes` is satisfied by a renamed
    // `.ico__stroke-OLD`, which is how the mark's version of this test first
    // passed while the rule it guarded was gone.
    const unstyled = [...classes].filter((name) => !new RegExp(`\\.${name}(?![\\w-])`).test(css));

    expect(unstyled).toEqual([]);
  });

  it('gives the two letter modes the same stone', () => {
    // «احزر الحرف» and «الإنجليزية» are the same kind of thing — a letter
    // arriving as a stone — and that is said by their sharing the app's own
    // crystal. The dog and the music deliberately do not have it.
    const outline = (mode: string): string | null =>
      createModeIcon(mode).querySelector('.ico__stroke')?.getAttribute('d') ?? null;

    expect(outline('arabic')).toBe(outline('english'));
    expect(outline('arabic')).not.toBe(outline('dog'));
  });
});
