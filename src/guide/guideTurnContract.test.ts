import { describe, expect, it } from 'vitest';
import { getDrawable } from '@/config/drawables';
import { MAX_LINE_LENGTH, MAX_OFFER, parseGuideTurn } from './guideTurnContract';

/**
 * These are the tests that matter most in the AI layer.
 *
 * Everything else can fail and cost a child a nicer sentence. This is the only
 * thing standing between a language model's output and the game's data, so each
 * case here is a way that boundary could be got wrong.
 */
describe('parseGuideTurn', () => {
  it('takes a well-formed turn', () => {
    const turn = parseGuideTurn({
      line: 'مرحباً! ماذا نرسم اليوم؟',
      expression: 'excited',
      draw: 'alif',
      offer: ['baa', 'star'],
    });

    expect(turn?.line).toBe('مرحباً! ماذا نرسم اليوم؟');
    expect(turn?.expression).toBe('excited');
    expect(turn?.draw?.id).toBe('alif');
    expect(turn?.offer?.map((d) => d.id)).toEqual(['baa', 'star']);
  });

  it('takes the glyph from the game and not from the model', () => {
    const turn = parseGuideTurn({
      line: 'هذا حرف الألف',
      draw: 'alif',
      // A model that also volunteers a glyph must not be able to substitute one.
      glyph: 'DROP TABLE',
      name: 'not this either',
    });

    // The id is looked up; everything else the model said about the drawable is
    // ignored, so no model text ever reaches the rasteriser.
    expect(turn?.draw).toBe(getDrawable('alif'));
    expect(turn?.draw?.glyph).toBe('ا');
  });

  it('refuses a turn that asks to draw something the game does not have', () => {
    // Rejecting the whole turn rather than dropping the field: praising the
    // right letter while drawing nothing teaches a child something false, and a
    // plain scripted reply is better than a confident wrong one.
    expect(parseGuideTurn({ line: 'شاهد!', draw: 'triangle' })).toBeUndefined();
    expect(parseGuideTurn({ line: 'شاهد!', draw: 42 })).toBeUndefined();
  });

  it('drops unknown ids from an offer instead of losing the whole turn', () => {
    const turn = parseGuideTurn({
      line: 'اختر',
      offer: ['baa', 'unicorn', 'star', 7, null, 'baa'],
    });

    // A half-usable set of buttons still lets the child play. Duplicates go too,
    // or the same letter appears twice in one row.
    expect(turn?.offer?.map((d) => d.id)).toEqual(['baa', 'star']);
  });

  it('keeps the previous offer when nothing usable is offered', () => {
    const turn = parseGuideTurn({ line: 'اختر', offer: ['unicorn'] });

    // Absent, not empty: `DrawingSession` treats a missing offer as "keep what
    // is on screen", and an empty one would leave the child with no buttons.
    expect(turn?.offer).toBeUndefined();
  });

  it('caps an offer that would bury the child in buttons', () => {
    const turn = parseGuideTurn({
      line: 'اختر',
      offer: ['alif', 'baa', 'taa', 'thaa', 'jeem', 'haa', 'khaa', 'daal', 'raa', 'zay'],
    });

    expect(turn?.offer?.length).toBe(MAX_OFFER);
  });

  it('caps a runaway line rather than letting it push the buttons off screen', () => {
    const turn = parseGuideTurn({ line: 'ا'.repeat(500) });

    // The genie's reading clock is driven by line length, so this also bounds
    // how long a child waits before they may choose again.
    expect(turn?.line.length).toBe(MAX_LINE_LENGTH);
  });

  it('strips control and direction-overriding characters out of a line', () => {
    const turn = parseGuideTurn({ line: 'مرحبا\u0000 \u202eبك' });

    // A bidirectional override can make Arabic render as something other than
    // what it says, and it is the one way text alone could mislead a child.
    expect(turn?.line).toBe('مرحبا بك');
  });

  it('refuses a turn with nothing to say', () => {
    expect(parseGuideTurn({ line: '   ' })).toBeUndefined();
    expect(parseGuideTurn({ line: 42 })).toBeUndefined();
    expect(parseGuideTurn({ expression: 'happy' })).toBeUndefined();
  });

  it('refuses anything that is not an object', () => {
    for (const raw of [null, undefined, 'a line', 7, ['line'], true]) {
      expect(parseGuideTurn(raw)).toBeUndefined();
    }
  });

  it('falls back to a safe expression rather than throwing away a good line', () => {
    const turn = parseGuideTurn({ line: 'أهلاً', expression: 'furious' });

    // The expression moves two dots and a mouth curve. Losing the sentence over
    // it would be the wrong trade.
    expect(turn?.expression).toBe('happy');
  });

  it('carries nothing the model invented', () => {
    const turn = parseGuideTurn({ line: 'أهلاً', onOffer: 'x', __proto__: { evil: true } });

    expect(Object.keys(turn as object).sort()).toEqual(['expression', 'line']);
  });
});
