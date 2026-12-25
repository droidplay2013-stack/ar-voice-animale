import { afterEach, describe, expect, it, vi } from 'vitest';
import { Color, PerspectiveCamera, type Mesh, type ShaderMaterial } from 'three';
import { carryColoursOut, WordFigure } from './WordFigure';
import * as sampler from './ShapeSampler';

/** A filled square standing in for a picture: jsdom has no canvas to draw one on. */
function square(): sampler.GlyphRaster {
  const size = 64;
  const alpha = new Float32Array(size * size);
  for (let y = 16; y < 48; y++) for (let x = 16; x < 48; x++) alpha[y * size + x] = 1;
  const canvas = document.createElement('canvas');
  return { canvas, alpha, size, minX: 16, maxX: 47, minY: 16, maxY: 47, width: 32, height: 32 } as never;
}

function standing(): { figure: WordFigure; body: Mesh; shadow: Mesh } {
  vi.spyOn(sampler, 'rasteriseGlyph').mockReturnValue(square());
  const figure = new WordFigure({ height: 0.2 });
  expect(figure.cut('🤖')).toBe(true);
  figure.show();
  figure.update(1);
  return {
    figure,
    body: figure.object3D.getObjectByName('word-figure') as Mesh,
    shadow: figure.object3D.getObjectByName('word-figure-shadow') as Mesh,
  };
}

describe('WordFigure', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reports a failed cut instead of showing an empty figure', () => {
    // No canvas here, so this is the real path on any host without one. The
    // quiz reads the result and falls back to dust rather than showing nothing.
    const figure = new WordFigure();
    expect(figure.cut('🐰', 'hop')).toBe(false);
    expect(figure.currentRaster).toBeUndefined();
    figure.dispose();
  });

  it('is one solid body and not a see-through picture', () => {
    // «كانه طبقات مكررة . اريده كانه جسم واحد 3d»
    const { figure, body } = standing();
    body.geometry.computeBoundingBox();
    const box = body.geometry.boundingBox!;
    expect((box.max.z - box.min.z) * body.scale.z).toBeGreaterThan(0.02);
    expect((body.material as ShaderMaterial).depthWrite).toBe(true);
    figure.dispose();
  });

  it('does everything the letter beside it is doing', () => {
    // «اريد للمؤثرات ان تؤثر على الباء والبيت»
    const { figure, body } = standing();
    const holder = body.parent!;
    const still = { swell: 1, lift: 0, aside: 0, turn: 0, tilt: 0, squash: 0, dance: 0, colour: new Color() };
    const at = (change: object) => {
      figure.moveWith({ ...still, ...change });
      figure.update(0);
      return { y: holder.position.y, x: holder.position.x, turn: holder.rotation.y, tilt: holder.rotation.z, size: holder.scale.x };
    };
    const rest = at({});
    expect(at({ lift: 0.1 }).y - rest.y).toBeCloseTo(0.1);
    expect(at({ aside: 0.04 }).x - rest.x).toBeCloseTo(0.04);
    expect(at({ turn: 1 }).turn - rest.turn).toBeCloseTo(1);
    expect(at({ tilt: -0.3 }).tilt - rest.tilt).toBeCloseTo(-0.3);
    expect(at({ swell: 2 }).size).toBeGreaterThan(1.4);
    figure.dispose();
  });

  it('swings to both sides of the child, so the depth is seen', () => {
    const { figure, body } = standing();
    const camera = new PerspectiveCamera();
    camera.position.set(0, 0, 1);
    camera.updateMatrixWorld();
    const headings: number[] = [];
    for (let i = 0; i < 600; i++) {
      figure.update(1 / 60, camera);
      headings.push(body.parent!.rotation.y);
    }
    expect(Math.max(...headings)).toBeGreaterThan(0.4);
    expect(Math.min(...headings)).toBeLessThan(-0.4);
    // Never so far that the picture is lost to its edge.
    expect(Math.max(...headings.map(Math.abs))).toBeLessThan(1);
    figure.dispose();
  });

  it('is dimmed by a dark room and not thinned by it', () => {
    const { figure, body } = standing();
    figure.setRoomLight(0.6);
    figure.update(1 / 60);
    const { uniforms } = body.material as ShaderMaterial;
    expect(uniforms['uLight']!.value).toBe(0.6);
    expect(uniforms['uOpacity']!.value).toBe(1);
    figure.dispose();
  });

  it('keeps its shadow on the table, however high it stands', () => {
    const { figure, shadow } = standing();
    figure.object3D.position.y = 0.3;
    figure.update(1 / 60);
    expect(figure.object3D.position.y + shadow.position.y).toBeCloseTo(0.003);
    figure.dispose();
  });

  it('survives being updated and disposed without ever being cut', () => {
    const figure = new WordFigure();
    expect(figure.isShowing).toBe(false);
    figure.show();
    for (let i = 0; i < 60; i++) figure.update(1 / 60);
    expect(() => figure.dispose()).not.toThrow();
  });

  describe('its colours', () => {
    const size = 64;
    /** A square with a line round it, `inner` coloured inside the line. */
    function lined(inner: readonly number[]): Uint8ClampedArray {
      const pixels = new Uint8ClampedArray(size * size * 4);
      for (let y = 16; y < 48; y++) {
        for (let x = 16; x < 48; x++) {
          const line = x < 18 || x > 45 || y < 18 || y > 45;
          pixels.set(line ? [0, 0, 0, 255] : [...inner, 255], (y * size + x) * 4);
        }
      }
      return pixels;
    }
    const at = (pixels: Uint8ClampedArray, x: number, y: number): number[] => [
      ...pixels.slice((y * size + x) * 4, (y * size + x) * 4 + 3),
    ];

    it('go round the side instead of the black line drawn round the picture', () => {
      const out = carryColoursOut(lined([230, 40, 30]), square().alpha, size);
      for (const [x, y] of [[16, 32], [16, 16], [47, 47], [14, 32], [32, 32]] as const) {
        expect(at(out, x, y)).toEqual([230, 40, 30]);
      }
    });

    it('keep what is dark inside, and a thing that is black itself', () => {
      const eyed = lined([230, 40, 30]);
      eyed.set([0, 0, 0, 255], (32 * size + 32) * 4);
      expect(at(carryColoursOut(eyed, square().alpha, size), 32, 32)).toEqual([0, 0, 0]);
      const black = carryColoursOut(lined([20, 20, 20]), square().alpha, size);
      expect(at(black, 16, 32)).toEqual([20, 20, 20]);
    });
  });
});
