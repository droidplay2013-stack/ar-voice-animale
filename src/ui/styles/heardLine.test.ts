import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * **«سمعتُ» must not sit flush against the child's own words.**
 *
 * It did, for as long as the line existed, and the stylesheet looked right:
 * `.heard__label` carried `margin-inline-end: 0.4rem`. Two things made that
 * read as nothing — the label is a smaller font than the text beside it, and
 * 0.4rem of margin between two inline spans of RTL Arabic is about one letter.
 * So the diagnostic that exists to be read quickly was the hardest thing on
 * the screen to read.
 *
 * jsdom computes no layout, so no DOM test can see it. This reads the
 * stylesheet as text, like `overlayTaps.test.ts`, and asserts the thing that
 * actually holds the two apart: a gap on the container, which cannot be
 * collapsed, inherited away, or lost by a later change to the label's font.
 */
const CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.css'), 'utf8');

/** The body of one top-level rule, by exact selector. */
function body(selector: string): string {
  for (const block of CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if ((block[1] ?? '').trim() === selector) return block[2] ?? '';
  }
  throw new Error(`no rule for ${selector}`);
}

describe('the heard line keeps its label off the transcript', () => {
  it('lays the line out as a row with a gap, not as a block with a margin', () => {
    const shown = body('.heard--visible');

    expect(shown).toMatch(/display:\s*flex/);
    expect(shown).toMatch(/gap:/);
  });

  it('leaves a gap wide enough to read as a space', () => {
    // 0.4rem was the margin that failed. Anything at or below it is the same
    // bug with a different property name.
    const gap = /gap:\s*([^;]+);/.exec(body('.heard--visible'))?.[1] ?? '';
    const widest = Math.max(
      ...[...gap.matchAll(/([\d.]+)rem/g)].map((m) => Number.parseFloat(m[1] as string)),
    );

    expect(widest).toBeGreaterThan(0.4);
  });

  it('does not leave the old margin behind to compete with the gap', () => {
    // Two mechanisms for one space is how the next person ends up changing the
    // one that does nothing and concluding the stylesheet is lying to them.
    expect(body('.heard__label')).not.toMatch(/margin/);
  });
});
