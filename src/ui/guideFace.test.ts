import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGuideFace } from './guideFace';

/**
 * فوفو, as the start page draws him.
 *
 * Whether he is cute is a question for eyes. These hold the things that have
 * actually gone wrong in a drawing on this page: an SVG built in the HTML
 * namespace that renders nothing, a decorative image a reader announces, a
 * class the stylesheet no longer has, and a `fill: url(#id)` pointing at a
 * gradient that was never defined — which paints the face black.
 */
describe('the genie on the start page', () => {
  it('is drawn in the SVG namespace, not the HTML one', () => {
    const face = createGuideFace();

    expect(face.namespaceURI).toBe('http://www.w3.org/2000/svg');
    for (const element of face.querySelectorAll('*')) {
      expect(element.namespaceURI).toBe('http://www.w3.org/2000/svg');
    }
  });

  it('says nothing to a screen reader', () => {
    expect(createGuideFace().getAttribute('aria-hidden')).toBe('true');
  });

  it('defines every gradient it paints with', () => {
    // `fill: url(#foufou-core)` with no such gradient in the document is not an
    // error anywhere — the browser falls back to black, so the whole face goes
    // dark and the only clue is that it looks wrong.
    const face = createGuideFace();
    const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');

    const referenced = [...css.matchAll(/url\(#(foufou[\w-]*)\)/g)].map((match) => match[1]);

    expect(referenced.length).toBeGreaterThan(0);
    for (const id of referenced) {
      expect(face.querySelector(`#${id}`)).not.toBeNull();
    }
  });

  it('has two eyes, each blinking about its own centre', () => {
    // The blink is a `scaleY`, so without a per-eye origin both eyes squash
    // towards the middle of the box and he winks sideways.
    const eyes = [...createGuideFace().querySelectorAll('.foufou__eye')];

    expect(eyes).toHaveLength(2);
    for (const eye of eyes) {
      expect((eye as SVGGElement).style.transformOrigin).not.toBe('');
    }
  });

  it('keeps the proportions the scene uses', () => {
    // Every measurement is `GuideCharacter`'s own, scaled to a 100-unit box. A
    // face that is merely similar is a second character, and a child notices
    // that before an adult does. These two are the ones cuteness rests on: the
    // eyes are 0.28 of the radius and sit 0.37 apart.
    const face = createGuideFace();
    const core = face.querySelector('.foufou__core') as SVGCircleElement;
    const eyes = [...face.querySelectorAll('.foufou__eye .foufou__ink')] as SVGCircleElement[];

    const r = Number(core.getAttribute('r'));
    const eyeR = Number(eyes[0]!.getAttribute('r'));
    const spacing = Math.abs(
      Number(eyes[0]!.getAttribute('cx')) - Number(eyes[1]!.getAttribute('cx')),
    );

    expect(eyeR / r).toBeCloseTo(0.28, 2);
    expect(spacing / 2 / r).toBeCloseTo(0.37, 2);
  });

  it('is styled by every class it draws', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');
    const face = createGuideFace();

    const classes = new Set<string>();
    for (const element of [face, ...face.querySelectorAll('*')]) {
      for (const name of element.getAttribute('class')?.split(/\s+/) ?? []) classes.add(name);
    }

    // Matched as a whole selector token: a bare `includes` is satisfied by a
    // renamed `.foufou__ink-OLD`, which is how an earlier version of this check
    // passed while the rule it guarded had been renamed away.
    const unstyled = [...classes].filter((name) => !new RegExp(`\\.${name}(?![\\w-])`).test(css));

    expect(unstyled).toEqual([]);
  });
});
