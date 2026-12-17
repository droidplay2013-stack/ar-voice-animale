import { describe, expect, it } from 'vitest';
import { getDrawable } from '@/config/drawables';
import { GUIDE_LINES, type GuideLineBank } from '@/config/guideLines';
import { ScriptedGuideBrain } from './ScriptedGuideBrain';

const ALIF = getDrawable('alif')!;
const STAR = getDrawable('star')!;

/** A bank with one specific line, to test that specific beats generic. */
const BANK: GuideLineBank = {
  greetings: ['أهلاً'],
  replies: { alif: ['الألف! خطٌّ واقفٌ كالنخلة.'] },
  letterReplies: ['هذا {name}'],
  shapeReplies: ['هذه {name}'],
  masculineShapeReplies: ['هذا {name}'],
  cannotDraw: ['لا أعرفها'],
};

describe('ScriptedGuideBrain and the offline phrase bank', () => {
  it('prefers a line written for this particular letter', async () => {
    const brain = new ScriptedGuideBrain({ lines: BANK, random: () => 0 });

    // The whole reason for harvesting: a sentence about the alif that a
    // template could never produce.
    expect((await brain.respondTo(ALIF)).line).toBe('الألف! خطٌّ واقفٌ كالنخلة.');
  });

  it('falls back to a template for anything the bank does not cover', async () => {
    const brain = new ScriptedGuideBrain({ lines: BANK, random: () => 0 });

    // A bank with holes in it is fine, and that is what lets it be filled a
    // few letters at a time rather than all forty at once.
    expect((await brain.respondTo(STAR)).line).toBe('هذه نجمة');
  });

  it('does not go looking for a line on the prototype chain', async () => {
    const brain = new ScriptedGuideBrain({
      lines: { ...BANK, replies: {} },
      random: () => 0,
    });

    // `replies` is keyed by ids that come from data. A plain property read
    // would find `constructor` or `toString` on any object and try to pick a
    // "line" out of it.
    const sneaky = { ...ALIF, id: 'constructor' };
    expect((await brain.respondTo(sneaky)).line).toBe('هذا حرف ألف');
  });

  it('never hands out an empty line', async () => {
    const brain = new ScriptedGuideBrain({
      lines: { ...BANK, replies: { alif: [] } },
      random: () => 0,
    });

    // An empty array in the bank must fall through to the template, not produce
    // a genie that says nothing.
    expect((await brain.respondTo(ALIF)).line).toBe('هذا حرف ألف');
  });
});

describe('the shipped phrase bank', () => {
  it('is keyed only by things the game can draw', () => {
    // A line keyed to an id nothing looks up is dead the moment it is written.
    // The bake tool checks this too; this catches a hand edit.
    for (const id of Object.keys(GUIDE_LINES.replies)) {
      expect(getDrawable(id), `"${id}" is not a drawable`).toBeDefined();
    }
  });

  it('always has something to fall back on', () => {
    // `replies` may be empty — the bank starts that way — but the templates and
    // the greetings may not, or the genie has nothing to say at all.
    expect(GUIDE_LINES.greetings.length).toBeGreaterThan(0);
    expect(GUIDE_LINES.letterReplies.length).toBeGreaterThan(0);
    expect(GUIDE_LINES.shapeReplies.length).toBeGreaterThan(0);
  });

  it('holds no line the turn contract would truncate', () => {
    const all = [
      ...GUIDE_LINES.greetings,
      ...GUIDE_LINES.letterReplies,
      ...GUIDE_LINES.shapeReplies,
      ...Object.values(GUIDE_LINES.replies).flat(),
    ];

    for (const line of all) {
      expect(line.trim(), 'an empty line leaves the genie silent').not.toBe('');
      expect(line.length, `too long: "${line}"`).toBeLessThanOrEqual(140);
    }
  });
});
