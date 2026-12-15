import { describe, expect, it } from 'vitest';
import {
  DRAWABLES,
  drawablesOfKind,
  findDrawableByPhrase,
  getDrawable,
} from './drawables';

describe('drawables', () => {
  it('covers the whole Arabic alphabet', () => {
    const letters = drawablesOfKind('letter');

    // Twenty-eight letters. A child asked to pick one should never find a gap.
    expect(letters).toHaveLength(28);
  });

  it('gives every entry a unique id', () => {
    const ids = DRAWABLES.map((drawable) => drawable.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every entry something to draw and something to say', () => {
    for (const drawable of DRAWABLES) {
      expect(drawable.glyph.length).toBeGreaterThan(0);
      expect(drawable.name.length).toBeGreaterThan(0);
      // Without a phrase the entry is unreachable the moment voice lands.
      expect(drawable.phrases.length).toBeGreaterThan(0);
    }
  });

  it('stores letters in their isolated form', () => {
    // A letter drawn alone is what a child is learning to recognise; the joined
    // forms belong inside words and would rasterise differently.
    expect(getDrawable('alif')?.glyph).toBe('ا');
    expect(getDrawable('baa')?.glyph).toBe('ب');
    expect(getDrawable('haa-soft')?.glyph).toBe('ه');
  });

  it('resolves what a child would say to what the genie draws', () => {
    expect(findDrawableByPhrase('ألف')?.id).toBe('alif');
    expect(findDrawableByPhrase(' نجمة ')?.id).toBe('star');
    expect(findDrawableByPhrase('شيء غير موجود')).toBeUndefined();
  });

  it('never lets two entries answer to the same phrase', () => {
    const seen = new Map<string, string>();
    for (const drawable of DRAWABLES) {
      for (const phrase of drawable.phrases) {
        // A collision means the first entry silently wins forever, and the
        // second is unreachable by voice with no error anywhere.
        expect(seen.has(phrase), `"${phrase}" claimed by ${seen.get(phrase)}`).toBe(false);
        seen.set(phrase, drawable.id);
      }
    }
  });
});

describe('what the guide calls each letter', () => {
  it('names the letter, never draws its shape as a name', () => {
    // A child learning ج is learning to call it "جيم". A guide that says
    // "حرف ج" is naming the drawing rather than the letter — which is the one
    // thing this game exists to teach.
    expect(getDrawable('jeem')?.name).toBe('حرف جيم');
    expect(getDrawable('ayn')?.name).toBe('حرف عين');
    expect(getDrawable('yaa')?.name).toBe('حرف ياء');
  });

  it('gives every letter a name longer than the glyph itself', () => {
    for (const drawable of drawablesOfKind('letter')) {
      // `حرف` plus a one-character glyph is five characters; a real name is
      // always more. This catches a row that was left un-widened.
      expect(drawable.name.length, `"${drawable.name}" is not a name`).toBeGreaterThan(5);
      expect(drawable.name.startsWith('حرف ')).toBe(true);
    }
  });

  it('never names two letters the same thing', () => {
    const names = drawablesOfKind('letter').map((d) => d.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
