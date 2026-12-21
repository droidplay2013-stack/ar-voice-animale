import { describe, expect, it } from 'vitest';
import { normalizeSpoken, phoneticFold, spokenWords } from './spokenText';

/**
 * The one shape a heard sentence is put into before anything compares it.
 *
 * Tested on its own because every matcher in the game depends on it and none of
 * them can see it: a letter quiz that answers F for E looks like a broken
 * matcher, and the cause was two lines of this file in the wrong order.
 */
describe('normalising what was heard', () => {
  it('folds the case before it collapses the doubles', () => {
    // **The order is the whole of it.** A repeat is only a repeat once both
    // halves are the same character, and no transcript is lower case — Scribe
    // returns a capitalised sentence. Collapsing first let «Ee» keep its
    // double while the config's «ee» lost it, so the two never met.
    expect(normalizeSpoken('Ee')).toBe('e');
    expect(normalizeSpoken('ee')).toBe('e');
    expect(normalizeSpoken('Bee')).toBe('be');
    expect(normalizeSpoken('Aa')).toBe('a');
  });

  it('throws away what nobody said', () => {
    expect(normalizeSpoken('جِيم.')).toBe('جيم');
    expect(normalizeSpoken('  جيم  ')).toBe('جيم');
    expect(normalizeSpoken('جييييم')).toBe('جيم');
    expect(normalizeSpoken('أحمد')).toBe('احمد');
    expect(normalizeSpoken('علىّ')).toBe('علي');
  });

  it('keeps the article alongside the word it was stripped from', () => {
    // «ال» also opens real words, so dropping it outright would search for
    // «روس» in «دروس». Both forms are offered and the caller scores each.
    expect(spokenWords('هذا حرف الجيم')).toContain('جيم');
    expect(spokenWords('هذا حرف الجيم')).toContain('الجيم');
  });

  it('folds only the sounds an engine cannot separate', () => {
    // Long vowels stay: folding ا, و and ي together turns «واو» into one
    // repeated character, and a one-character name matches nothing, or all.
    expect(phoneticFold('دال')).toBe(phoneticFold('ذال'));
    expect(phoneticFold('قاف')).toBe(phoneticFold('كاف'));
    expect(phoneticFold('واو')).toBe('واو');
  });
});
