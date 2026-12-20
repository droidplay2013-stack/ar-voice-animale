import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The stylesheet as a whole, rather than any one rule in it.
 *
 * **This exists because of a redesign that was never visible.** The ASR switch
 * was rebuilt as a segmented track with a sliding highlight, every test passed,
 * and the change shipped — but the block it replaced was still in the file
 * further down, and a later rule of equal specificity wins. So the page kept
 * drawing the old stacked cards and nothing anywhere said so: the DOM was
 * right, the classes were right, and the only wrong thing was 1,153 characters
 * of dead CSS that no test could see.
 *
 * A duplicate selector is not always a mistake — media queries and deliberate
 * cascade layering both repeat selectors legitimately — so this only looks at
 * top-level rules, which is where an abandoned block ends up.
 */
function topLevelSelectors(css: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let head = '';

  for (const char of css) {
    if (char === '{') {
      depth += 1;
      // Only a selector at depth 0 opens a top-level rule; anything deeper is
      // inside a media query or a `@keyframes`, where repeats are expected.
      if (depth === 1) {
        const selector = head.replace(/\/\*[\s\S]*?\*\//g, '').trim();
        if (selector && !selector.startsWith('@')) found.push(selector.replace(/\s+/g, ' '));
      }
      head = '';
    } else if (char === '}') {
      depth -= 1;
      head = '';
    } else if (depth === 0) {
      head += char;
    }
  }

  return found;
}

describe('the stylesheet', () => {
  const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');

  it('declares each top-level selector once', () => {
    const seen = new Map<string, number>();
    for (const selector of topLevelSelectors(css)) {
      seen.set(selector, (seen.get(selector) ?? 0) + 1);
    }

    const repeated = [...seen].filter(([, count]) => count > 1).map(([selector]) => selector);

    expect(repeated).toEqual([]);
  });

  it('never squeezes a screen\u2019s blocks or centres them off the top', () => {
    // **Both halves of one bug.** A screen is a centred flex column, and on a
    // page taller than the phone that meant two separate failures at once: the
    // rows were shrunk below their own text, which then spilled over the
    // background of the block beneath, and the overflow above the viewport
    // could not be scrolled to. Either one alone is enough to lose the first
    // row, so both are guarded here.
    const screen = css.slice(css.indexOf('.screen {'));
    const rule = screen.slice(0, screen.indexOf('}'));

    expect(rule).toContain('justify-content: safe center');
    expect(css).toMatch(/\.screen > \* \{\s*flex-shrink: 0;/);
  });

  it('draws the start page\u2019s panels opaque over the lit field', () => {
    // **Why this matters enough to guard.** The page is lit from the top, and
    // every panel on it used to be a few per cent of white: a row therefore
    // showed whatever part of the field lay behind it, so the top row read
    // lighter than the bottom one and the badge beside each icon inherited the
    // difference \u2014 reported as the icons looking like they sat on the dark and
    // the light background at the same time. A panel that is read against a
    // gradient has to be opaque, or where it sits decides what colour it is.
    const panels = ['.menu__button', '.settings', '.asr__choices'];

    for (const panel of panels) {
      const rule = css.slice(css.indexOf(`${panel} {`));
      const background = /background:\s*([^;]+);/.exec(rule.slice(0, rule.indexOf('}')));

      expect(background, `${panel} declares no background`).not.toBeNull();

      // Resolved through `:root`, because a row paints with `var(--surface)` \u2014
      // reading the declaration alone would let the token itself go
      // translucent without a word, which is the same bug one level up.
      const declared = background?.[1] ?? '';
      const token = /var\((--[\w-]+)\)/.exec(declared);
      const value = token
        ? (new RegExp(`${token[1]}:\\s*([^;]+);`).exec(css)?.[1] ?? '')
        : declared;

      expect(value, `${panel} resolves to nothing`).not.toBe('');
      expect(value, `${panel} is translucent`).not.toMatch(/rgba|transparent/);
    }

    // And the field itself has no sideways variation, so one row cannot be
    // lighter at its middle than at its ends.
    // `body` opens two rules \u2014 it shares the first with `html`, where it is also
    // on its own line, so take the one that actually paints.
    const painted = [...css.matchAll(/^body \{[\s\S]*?\}/gm)].map((hit) => hit[0]);
    const field = painted.find((rule) => rule.includes('background'));

    expect(field, 'no body rule paints a background').toBeDefined();
    expect(field).toContain('linear-gradient(180deg');
  });

  it('reads selectors only at the top level', () => {
    // The parser is the whole test, so it is worth proving it can tell the two
    // apart — otherwise a stylesheet with one media query would fail forever
    // and the real check would be deleted as noise.
    const sample = `
      .a { color: red; }
      @media (prefers-reduced-motion: reduce) {
        .a { color: blue; }
      }
      @keyframes spin { from { opacity: 0; } to { opacity: 1; } }
    `;

    expect(topLevelSelectors(sample)).toEqual(['.a']);
  });

  /**
   * The hint that tells a child where to aim covered the thing it was telling
   * them to aim at. The reticle — the ring marking the spot the hit test found
   * — is drawn in 3D at that point, which on a phone held over a table lands at
   * or below the middle of the view. A hint in the middle sits on top of it.
   */
  it('keeps the placement hint clear of the reticle', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');
    const coach = css.slice(css.indexOf('.coach {'), css.indexOf('.coach--visible'));
    const margin = /margin:\s*([0-9.]+)(vh|px)/.exec(coach);
    expect(margin, '.coach must state its own top margin').toBeTruthy();
    const [, amount, unit] = margin as RegExpExecArray;
    // In view heights, anything from about a fifth down is over the reticle.
    if (unit === 'vh') expect(Number(amount)).toBeLessThan(18);
  });
});
