import { describe, expect, it } from 'vitest';
import { DRAWABLES } from '@/config/drawables';
import { hearDrawable } from './hearDrawable';
import { isLeadIn } from './leadIn';

/**
 * Telling half a sentence from a request that failed.
 *
 * The reported fault: «ما أن أقول ارسم لي… يبدأ في الطنطنة كأني قلت شيئاً
 * خاطئاً». Chrome settles an utterance on a pause rather than on a sentence,
 * and every child's «ارسم لي… نجمة» has a pause in it, because the thinking
 * happens after the asking. The genie read the first half as words it heard
 * and could not draw, and said so out loud over the second half.
 *
 * The danger in the fix is the opposite error: calling everything unrecognised
 * "probably unfinished" and never declining again, which takes away the only
 * honest answer the genie has for a horse.
 */
describe('an unfinished sentence', () => {
  it('knows the opening of a request when it arrives on its own', () => {
    expect(isLeadIn('ارسم لي')).toBe(true);
    expect(isLeadIn('ارسملي')).toBe(true);
    expect(isLeadIn('بدي')).toBe(true);
    expect(isLeadIn('ارسم لي حرف')).toBe(true);
    expect(isLeadIn('ممكن يا فوفو')).toBe(true);
  });

  it('is not fooled by a request that names something absent', () => {
    // The error that matters. There is no horse in the catalogue, and the
    // genie saying so is the difference between a genie that cannot and one
    // that is broken — silence here teaches a child that speaking does not
    // work at all.
    expect(isLeadIn('ارسم لي حصان')).toBe(false);
    expect(isLeadIn('بدي ديناصور')).toBe(false);
  });

  it('says nothing about silence', () => {
    expect(isLeadIn('')).toBe(false);
    expect(isLeadIn('   ')).toBe(false);
  });

  it('never has to judge a sentence that names something', () => {
    // Consulted only after the catalogue has been searched, which is what
    // makes «حرف» safe to list: «ارسم لي حرف عين» matches first and never
    // reaches here. Asserted rather than assumed, because the day the order
    // changes this is the test that fails.
    for (const said of ['ارسم لي حرف عين', 'ارسم لي نجمة', 'بدي سيارة يا فوفو']) {
      expect(hearDrawable(said, DRAWABLES)).toBeDefined();
    }
  });

  it('takes the second half on its own, so nothing has to be joined up', () => {
    // «ارسم لي» then «نجمة» — the child finishes, and the finish is a complete
    // request by itself. The same for a letter: «عين» alone is the letter.
    expect(hearDrawable('نجمة', DRAWABLES)?.id).toBe('star');
    expect(hearDrawable('عين', DRAWABLES)?.id).toBe('ayn');
  });
});
