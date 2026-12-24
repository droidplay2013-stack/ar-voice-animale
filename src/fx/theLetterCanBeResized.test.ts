import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Mesh } from 'three';
import { GlyphShadow } from './GlyphShadow';
import {
  LETTER_HEIGHT,
  LETTER_MAX_WIDTH,
  OPENING_LETTER_HEIGHT,
  OPENING_MAX_WIDTH,
} from './letterSize';
import type { GlyphRaster } from './ShapeSampler';

/**
 * **«حجم الحروف» has to move the letter the child is looking at.**
 *
 * There are two letters in a round. The dust gathers into one while the
 * question is being asked; a cut stone replaces it once the child has answered,
 * and the stone is the one that stays on screen for the rest of the round. The
 * dial reached the dust and only the dust — the stone's height was a constant
 * in `GlyphGem` with no way in from outside — so turning it moved a letter that
 * was already gone and left the big one alone. Reported twice: «لا زال حجم
 * الحرف لا يتغير. حجم الحرف كبير اريد تصغيره».
 *
 * The shadow is tested with real arithmetic because it takes a raster as an
 * argument and one can be written by hand. The stone rasterises inside `cut`,
 * which needs a 2D canvas jsdom does not have, so its wiring is read from the
 * source — the same split the existing `GlyphGem` tests already live with.
 */

/** A glyph box written by hand: a square letter filling half its canvas. */
function raster(): GlyphRaster {
  const size = 256;
  return {
    canvas: undefined as unknown as HTMLCanvasElement,
    alpha: new Float32Array(size * size),
    size,
    minX: 64,
    maxX: 192,
    minY: 64,
    maxY: 192,
    width: 128,
    height: 128,
  };
}

/** The flat quad the shadow is drawn on. */
function patch(shadow: GlyphShadow): Mesh {
  return shadow.object3D.children[0] as Mesh;
}

describe('the stone’s shadow', () => {
  it('shrinks and grows with the dial', () => {
    const shadow = new GlyphShadow();
    shadow.cut(raster());
    shadow.show(0);
    shadow.update(1);
    const asDesigned = patch(shadow).scale.x;

    shadow.setHeightScale(0.5);
    shadow.update(1);
    const halved = patch(shadow).scale.x;

    expect(asDesigned).toBeGreaterThan(0);
    expect(halved).toBeCloseTo(asDesigned * 0.5, 5);

    shadow.setHeightScale(2);
    shadow.update(1);
    expect(patch(shadow).scale.x).toBeCloseTo(asDesigned * 2, 5);

    shadow.dispose();
  });

  it('takes a new size without being handed the letter again', () => {
    // The dial is turned between rounds, when nothing is cutting anything. A
    // shadow that needed a fresh raster would simply stop following the stone.
    const shadow = new GlyphShadow();
    shadow.cut(raster());
    shadow.show(0);
    shadow.update(1);
    const before = patch(shadow).scale.x;

    shadow.setHeightScale(0.4);
    shadow.update(1);

    expect(patch(shadow).scale.x).not.toBeCloseTo(before, 5);
    shadow.dispose();
  });

  it('refuses a size that would make it vanish', () => {
    // Zero is a shadow nobody can see under a letter that is still there, and
    // a negative one turns the quad inside out.
    const shadow = new GlyphShadow();
    shadow.cut(raster());
    shadow.setHeightScale(0);
    shadow.show(0);
    shadow.update(1);

    expect(patch(shadow).scale.x).toBeGreaterThan(0);
    shadow.dispose();
  });
});

describe('the size a letter starts at', () => {
  it('is about a hand high, not half the scene', () => {
    // «حجم الحرف كبير اريد تصغيره . في بداية المشهد». It was 0.19 by 0.26.
    expect(LETTER_HEIGHT).toBeLessThanOrEqual(0.14);
    expect(LETTER_HEIGHT, 'too small to read at arm’s length').toBeGreaterThanOrEqual(0.1);
    expect(LETTER_MAX_WIDTH).toBeLessThanOrEqual(0.19);
  });

  it('is smaller in the dog’s opening too, by the same third', () => {
    // The first letter anybody sees in that mode, and it was the biggest of
    // the lot: 0.27 by 0.34.
    expect(OPENING_LETTER_HEIGHT).toBeLessThanOrEqual(0.19);
    expect(OPENING_MAX_WIDTH).toBeLessThanOrEqual(0.24);
    expect(OPENING_LETTER_HEIGHT, 'the word after it is only 0.8 of this').toBeGreaterThan(
      LETTER_HEIGHT,
    );
    const show = readFileSync('src/fx/IntroShow.ts', 'utf8');
    expect(show).toContain('options.letterHeight ?? OPENING_LETTER_HEIGHT');
    expect(show).toContain('options.stageWidth ?? OPENING_MAX_WIDTH');
  });

  it('casts a shadow of its own size without being told to', () => {
    const plain = new GlyphShadow();
    const told = new GlyphShadow({ height: LETTER_HEIGHT });
    for (const shadow of [plain, told]) {
      shadow.cut(raster());
      shadow.show(0);
      shadow.update(1);
    }
    expect(patch(plain).scale.x).toBeCloseTo(patch(told).scale.x, 6);
    plain.dispose();
    told.dispose();
  });

  for (const [where, path] of [
    ['the letter quiz', 'src/quiz/LetterQuizSession.ts'],
    ['the drawing studio', 'src/guide/DrawingSession.ts'],
  ] as const) {
    it(`is the same for the dust and the stone in ${where}`, () => {
      // Dust gathers into the letter and a stone takes its place. Two numbers
      // typed in two files is a letter that jumps in size as it hardens.
      const source = readFileSync(path, 'utf8');
      expect(source).toContain('letterHeight: LETTER_HEIGHT');
      expect(source).toContain('maxWidth: LETTER_MAX_WIDTH');
      expect(source).toMatch(/new GlyphGem\(\)/);
    });
  }
});

describe('the dial’s wiring to the stone', () => {
  const GEM = readFileSync('src/fx/GlyphGem.ts', 'utf8');
  const QUIZ = readFileSync('src/quiz/LetterQuizSession.ts', 'utf8');
  const STUDIO = readFileSync('src/guide/DrawingSession.ts', 'utf8');

  it('gives the stone a size that can be set at all', () => {
    expect(GEM).toMatch(/setHeightScale\(scale: number\): void/);
    // Applied to the letter already on screen, which is the whole point of a
    // dial. Re-cutting instead would redraw the distance field every frame of
    // the gesture.
    expect(GEM).toMatch(/if \(this\.currentRaster\) this\.fitTo\(this\.currentRaster\);/);
  });

  it('scales the width ceiling too, or wide letters ignore the dial', () => {
    // ا is tall and narrow, م is wide. Left unscaled, the ceiling would clamp
    // the wide ones at the designed width and the dial would move some letters
    // and not others.
    expect(GEM).toMatch(/this\.maxWidth \* this\.heightScale/);
  });

  for (const [where, source] of [
    ['the letter quiz', QUIZ],
    ['the drawing studio', STUDIO],
  ] as const) {
    it(`turns both letters and the shadow in ${where}`, () => {
      expect(source).toMatch(/this\.dust\.setLetterScale\(tuning\.letters\)/);
      expect(source).toMatch(/this\.gem\.setHeightScale\(tuning\.letters\)/);
      expect(source).toMatch(/this\.gemShadow\.setHeightScale\(tuning\.letters\)/);
    });
  }
});
