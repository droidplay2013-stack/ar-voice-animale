import { describe, expect, it } from 'vitest';
import { DRAWABLES } from '@/config/drawables';
import { templatesFor } from '@/config/guideLines';
import { VOICE_CLIPS } from '@/config/voiceClips';
import { clipKeys } from '@/audio/pronounce';

/**
 * That the guide confirms what it heard before it starts drawing.
 *
 * **A child who has just spoken into a phone is waiting for one thing: to find
 * out whether they were understood.** Both of the shape replies named the thing
 * — which is what the mode teaches — and neither said «I heard you», so the
 * seconds between asking and the dust gathering said nothing at all. Asked for
 * by name: «عندما يقول ارسم لي شجرة قل له حاضر سأرسم لك شجرة».
 */
describe('the guide\u2019s answer to a request', () => {
  it('can confirm what it heard, for every shape and every letter', () => {
    for (const drawable of DRAWABLES) {
      const confirms = templatesFor(drawable).filter((line) => line.includes('\u0633\u0623\u0631\u0633\u0645 \u0644\u0643'));
      expect(confirms.length, `${drawable.id} has no confirming reply`).toBeGreaterThan(0);
    }
  });

  it('never praises a request as though it were a right answer', () => {
    // «أحسنت» belongs to the quiz, where a child is shown a letter and names
    // it. Here the child asks, and praising them for asking tells them they
    // passed a test nobody set — which is how «أحسنت! هذا حرف باء» came to be
    // said to someone who had just requested a باء.
    for (const drawable of DRAWABLES) {
      for (const template of templatesFor(drawable)) {
        expect(template, `${drawable.id} is congratulated for asking`).not.toContain('\u0623\u062d\u0633\u0646\u062a');
      }
    }
  });

  it('has a recording for each one, in both genders', () => {
    // A written line with no clip is a silent guide, and this mode's whole
    // voice is baked — so an unrecorded confirmation would be worse than none.
    for (const drawable of DRAWABLES) {
      for (const template of templatesFor(drawable)) {
        if (!template.includes('\u0633\u0623\u0631\u0633\u0645 \u0644\u0643')) continue;
        const line = template.replace('{name}', drawable.name);
        const found = clipKeys(line).some((key) => Object.hasOwn(VOICE_CLIPS, key));
        expect(found, `no recording for "${line}"`).toBe(true);
      }
    }
  });
});
