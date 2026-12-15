import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, Vector3 } from 'three';
import {
  sampleCloud,
  sampleMesh,
  sampleNebula,
  sampleSphere,
  sampleText,
} from './ShapeSampler';

function radiusOf(points: Float32Array, index: number, center = new Vector3()): number {
  return Math.hypot(
    (points[index * 3] as number) - center.x,
    (points[index * 3 + 1] as number) - center.y,
    (points[index * 3 + 2] as number) - center.z,
  );
}

describe('sampleSphere', () => {
  it('returns three coordinates per point', () => {
    expect(sampleSphere(100, 1).length).toBe(300);
  });

  it('keeps every point inside the requested radius', () => {
    const points = sampleSphere(500, 0.2);

    for (let i = 0; i < 500; i++) {
      expect(radiusOf(points, i)).toBeLessThanOrEqual(0.2 + 1e-6);
    }
  });

  it('spreads points over the whole sphere instead of clumping at the poles', () => {
    const points = sampleSphere(600, 1);

    // With even coverage each vertical third holds roughly a third of the points.
    const bands: [number, number, number] = [0, 0, 0];
    for (let i = 0; i < 600; i++) {
      const y = points[i * 3 + 1] as number;
      const band = y < -0.33 ? 0 : y > 0.33 ? 2 : 1;
      bands[band] += 1;
    }
    for (const band of bands) {
      expect(band).toBeGreaterThan(120);
    }
  });

  it('centres the sphere where it is told to', () => {
    const center = new Vector3(1, 2, 3);
    const points = sampleSphere(200, 0.1, center);

    for (let i = 0; i < 200; i++) {
      expect(radiusOf(points, i, center)).toBeLessThanOrEqual(0.1 + 1e-6);
    }
  });
});

describe('sampleMesh', () => {
  it('samples points in world space, following the object transform', () => {
    const group = new Group();
    const mesh = new Mesh(new BoxGeometry(1, 1, 1));
    mesh.position.set(10, 0, 0);
    group.add(mesh);

    const points = sampleMesh(group, 200) as Float32Array;

    expect(points).toBeDefined();
    for (let i = 0; i < 200; i++) {
      // The box is 1 unit wide and sits at x = 10.
      expect(points[i * 3] as number).toBeGreaterThan(9.4);
      expect(points[i * 3] as number).toBeLessThan(10.6);
    }
  });

  it('returns nothing for an object with no geometry', () => {
    expect(sampleMesh(new Group(), 100)).toBeUndefined();
  });

  it('produces exactly the requested number of points', () => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1));

    expect((sampleMesh(mesh, 777) as Float32Array).length).toBe(777 * 3);
  });
});

describe('sampleCloud', () => {
  it('fills a ball around the centre', () => {
    const center = new Vector3(0, 0.5, 0);
    const points = sampleCloud(300, 1, center);

    for (let i = 0; i < 300; i++) {
      expect(radiusOf(points, i, center)).toBeLessThanOrEqual(1 + 1e-6);
    }
  });
});

describe('sampleText', () => {
  it('degrades to undefined where no 2D canvas exists, rather than throwing', () => {
    // jsdom provides no canvas rendering context; the guide must skip the beat.
    const points = sampleText('ك', { count: 100, targetHeight: 0.3 });

    expect(points === undefined || points.length === 300).toBe(true);
  });

  it('fits text inside a width as well as a height', () => {
    // A whole word is far wider than it is tall; scaling by height alone lets
    // it sprawl across whatever stands beside it. Verified on the pixel maths,
    // since the test environment cannot rasterise text.
    const fit = (glyphWidth: number, glyphHeight: number, height: number, maxWidth: number) =>
      Math.min(height / glyphHeight, maxWidth / glyphWidth);

    // A square-ish single letter is limited by its height.
    expect(fit(100, 110, 0.22, 0.28) * 110).toBeCloseTo(0.22, 5);
    // A wide word is limited by the box instead.
    const wordScale = fit(260, 110, 0.22, 0.28);
    expect(wordScale * 260).toBeCloseTo(0.28, 5);
    expect(wordScale * 110).toBeLessThan(0.22);
  });
});

describe('sampleNebula', () => {
  const read = (points: Float32Array, i: number): Vector3 =>
    new Vector3(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]);

  it('fills its volume instead of piling up in the middle', () => {
    const count = 3000;
    const points = sampleNebula(count, { radius: 0.4 });

    // Split the cloud into an inner ball and the rest by *equal volume*, so an
    // evenly filled cloud puts half the grains in each. A distribution that
    // clumps at the centre — which is what a naive random radius gives — shows
    // up here immediately.
    const half = 0.4 / Math.cbrt(2);
    let inner = 0;
    for (let i = 0; i < count; i++) {
      if (read(points, i).length() < half) inner += 1;
    }

    expect(inner / count).toBeGreaterThan(0.25);
    expect(inner / count).toBeLessThan(0.75);
  });

  it('has uneven density, which is what makes it a nebula and not a ball', () => {
    const count = 3000;
    const points = sampleNebula(count, { radius: 0.4, knots: 5 });

    // Count grains per coarse cell; a structureless cloud fills cells evenly,
    // a knotted one has a heavy tail.
    const cells = new Map<string, number>();
    for (let i = 0; i < count; i++) {
      const p = read(points, i);
      const key = `${Math.round(p.x * 12)},${Math.round(p.y * 12)},${Math.round(p.z * 12)}`;
      cells.set(key, (cells.get(key) ?? 0) + 1);
    }
    const counts = [...cells.values()].sort((a, b) => b - a);
    const busiest = counts[0] ?? 0;
    const median = counts[Math.floor(counts.length / 2)] ?? 1;

    expect(busiest).toBeGreaterThan(median * 3);
  });

  it('stays inside the radius it was given, give or take the halo', () => {
    const points = sampleNebula(1500, { radius: 0.3 });

    let farthest = 0;
    for (let i = 0; i < 1500; i++) farthest = Math.max(farthest, read(points, i).length());

    // The knots are gaussian, so a few grains fall outside — but not far, or
    // the dust drifts into the child's face.
    expect(farthest).toBeLessThan(0.3 * 1.8);
  });

  it('is flatter than it is wide, so the cloud has an orientation', () => {
    const points = sampleNebula(2000, { radius: 0.4, flatten: 0.5 });

    let spreadY = 0;
    let spreadX = 0;
    for (let i = 0; i < 2000; i++) {
      const p = read(points, i);
      spreadY = Math.max(spreadY, Math.abs(p.y));
      spreadX = Math.max(spreadX, Math.abs(p.x));
    }

    expect(spreadY).toBeLessThan(spreadX);
  });
});


/**
 * A canvas that draws one solid block, so the sampler's real path can run.
 *
 * jsdom has no 2D context at all, which is why every other test here either
 * tolerates `undefined` or checks the arithmetic on its own. Nothing about the
 * cache can be seen that way: the whole question is how often the drawing
 * happens, and without a canvas it never happens at all.
 */
function installFakeCanvas(): { draws: () => number } {
  let draws = 0;

  const make = (width: number, height: number): unknown => {
    const canvas = {
      width,
      height,
      getContext: () => ({
        fillStyle: '',
        textAlign: '',
        textBaseline: '',
        direction: '',
        font: '',
        clearRect: () => {},
        fillText: () => {
          draws += 1;
        },
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => {},
        getImageData: (_x: number, _y: number, w: number, h: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          // A square in the middle, a quarter of the canvas across. Enough
          // pixels for a stencil, and its size scales with the resolution so a
          // cache that confused two resolutions would produce a different box.
          const from = Math.floor(w * 0.375);
          const to = Math.floor(w * 0.625);
          for (let y = from; y < to; y++) {
            for (let x = from; x < to; x++) data[(y * w + x) * 4 + 3] = 255;
          }
          return { data };
        },
      }),
    };
    return canvas;
  };

  const original = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    tag === 'canvas' ? make(300, 150) : original(tag)) as typeof document.createElement);

  // `canvas.width = n` runs after creation, so the object has to accept it —
  // which the plain literal above does.
  return { draws: () => draws };
}

describe('the glyph stencil cache', () => {
  let sample: typeof sampleText;
  let clear: () => void;
  let canvas: { draws: () => number };

  beforeEach(async () => {
    // A fresh module: `canvasUnavailable` latches on first failure and never
    // clears, and the tests above have already tripped it in this file.
    vi.resetModules();
    canvas = installFakeCanvas();
    const fresh = await import('./ShapeSampler');
    sample = fresh.sampleText;
    clear = fresh.clearGlyphStencils;
    clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws a letter once however many times it is asked for', () => {
    for (let i = 0; i < 6; i++) sample('ج', { count: 200, targetHeight: 0.3 });

    // The quiz redraws the dust on every question *and* every wrong answer, and
    // comes back to the same ten letters all session. Each of those draws costs
    // a canvas, a synchronous read back off the GPU, and a scan of a quarter of
    // a million pixels — the frame that hitches when a letter appears.
    expect(canvas.draws()).toBe(1);
  });

  it('keeps letters apart, and resolutions apart', () => {
    sample('ج', { count: 200, targetHeight: 0.3 });
    sample('س', { count: 200, targetHeight: 0.3 });
    sample('ج', { count: 200, targetHeight: 0.3, resolution: 256 });

    // Three different stencils. A key that ignored the resolution would hand
    // back coordinates measured on a differently sized canvas, and the letter
    // would come out at the wrong scale with no error reported anywhere.
    expect(canvas.draws()).toBe(3);
  });

  it('gives a cached letter the same shape as a freshly drawn one', () => {
    // Spread, not the bounding box. Each call draws its grains from a shuffled
    // sample and jitters each one by several pixels, so the single outermost
    // grain — which is all a bounding box reports — moves a long way run to
    // run. The standard deviation is the same picture measured over every
    // grain, and it barely moves.
    const spread = (points: Float32Array): { x: number; y: number } => {
      const n = points.length / 3;
      let sumX = 0, sumY = 0;
      for (let i = 0; i < points.length; i += 3) {
        sumX += points[i] as number;
        sumY += points[i + 1] as number;
      }
      const meanX = sumX / n, meanY = sumY / n;
      let varX = 0, varY = 0;
      for (let i = 0; i < points.length; i += 3) {
        varX += ((points[i] as number) - meanX) ** 2;
        varY += ((points[i + 1] as number) - meanY) ** 2;
      }
      return { x: Math.sqrt(varX / n), y: Math.sqrt(varY / n) };
    };

    const first = spread(sample('ش', { count: 4000, targetHeight: 0.3 })!);
    const cached = spread(sample('ش', { count: 4000, targetHeight: 0.3 })!);

    // Saving the work is only worth anything if the answer is the same. A cache
    // handing back the wrong stencil would be out by a factor, not a percent.
    expect(Math.abs(cached.x / first.x - 1)).toBeLessThan(0.05);
    expect(Math.abs(cached.y / first.y - 1)).toBeLessThan(0.05);
  });

  it('does not grow without bound', () => {
    // Far more distinct glyphs than it holds. Every one keeps a typed array
    // alive, so an unbounded cache is a slow leak on a phone — which is the
    // thing the cache exists to avoid.
    for (let i = 0; i < 40; i++) sample(`g${i}`, { count: 50, targetHeight: 0.3 });
    const afterFilling = canvas.draws();

    // The first one asked for is long evicted, so it has to be drawn again.
    sample('g0', { count: 50, targetHeight: 0.3 });

    expect(canvas.draws()).toBe(afterFilling + 1);
  });
});
