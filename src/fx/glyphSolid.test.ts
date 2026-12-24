import { describe, expect, it } from 'vitest';
import { buildGlyphSolid, type GlyphSolid, type SolidSource } from './glyphSolid';

const SIZE = 128;

/** A shape given by how far inside it a pixel is. */
function drawn(depth: (x: number, y: number) => number): SolidSource {
  const alpha = new Float32Array(SIZE * SIZE);
  const box = { minX: SIZE, maxX: 0, minY: SIZE, maxY: 0 };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const value = Math.min(1, Math.max(0, depth(x, y) + 0.5));
      alpha[y * SIZE + x] = value;
      if (value < 0.4) continue;
      box.minX = Math.min(box.minX, x);
      box.maxX = Math.max(box.maxX, x);
      box.minY = Math.min(box.minY, y);
      box.maxY = Math.max(box.maxY, y);
    }
  }
  return { alpha, size: SIZE, ...box };
}

const ring = drawn((x, y) => 9 - Math.abs(Math.hypot(x - 64, y - 64) - 34));
const disc = drawn((x, y) => 40 - Math.hypot(x - 64, y - 64));
/** Two squares meeting at a corner, the case a naive cut leaves pinched. */
const corners = drawn((x, y) => {
  const box = (cx: number, cy: number): number => 15 - Math.max(Math.abs(x - cx), Math.abs(y - cy));
  return Math.max(box(49, 49), box(79, 79));
});

const point = (list: Float32Array, i: number): [number, number, number] => [
  list[i * 3]!,
  list[i * 3 + 1]!,
  list[i * 3 + 2]!,
];

/** Every edge, with the direction it was walked in by each face on it. */
function edges(solid: GlyphSolid): Map<string, number[]> {
  const found = new Map<string, number[]>();
  for (let i = 0; i < solid.indices.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = solid.indices[i + k]!;
      const b = solid.indices[i + ((k + 1) % 3)]!;
      const key = a < b ? `${a} ${b}` : `${b} ${a}`;
      found.set(key, [...(found.get(key) ?? []), a < b ? 1 : -1]);
    }
  }
  return found;
}

describe('one solid body', () => {
  it.each([
    ['a ring', ring],
    ['a disc', disc],
    ['two squares touching', corners],
  ])('is closed: %s', (_name, source) => {
    // «اريده كانه جسم واحد 3d». Two faces on every edge, walked opposite ways:
    // no gap to see into and nothing inside to see.
    const all = [...edges(buildGlyphSolid(source)).values()];
    expect(all.length).toBeGreaterThan(500);
    expect(all.every((ways) => ways.length === 2 && ways[0]! + ways[1]! === 0)).toBe(true);
  });

  it('is outside out, and lit from the side it faces', () => {
    const solid = buildGlyphSolid(ring);
    let volume = 0;
    let wrong = 0;
    for (let i = 0; i < solid.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => point(solid.positions, solid.indices[i + k]!)) as [
        [number, number, number],
        [number, number, number],
        [number, number, number],
      ];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
      const face = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ] as const;
      volume += (a[0] * face[0] + a[1] * face[1] + a[2] * face[2]) / 6;
      const n = point(solid.normals, solid.indices[i]!);
      if (Math.hypot(...face) > 1e-8 && face[0] * n[0] + face[1] * n[1] + face[2] * n[2] < 0) wrong++;
    }
    expect(volume).toBeGreaterThan(0);
    expect(wrong / (solid.indices.length / 3)).toBeLessThan(0.01);
  });

  it('is thickest along the middle of a stroke and round at its edge', () => {
    const solid = buildGlyphSolid(ring);
    const middle: number[] = [];
    const edge: number[] = [];
    for (let i = 0; i < solid.positions.length / 3; i += 2) {
      const [x, y, z] = point(solid.positions, i);
      const off = Math.abs(Math.hypot(x, y) * SIZE - 34);
      if (off < 1) middle.push(z);
      if (off > 8.95) edge.push(z);
    }
    expect(Math.min(...middle)).toBeGreaterThan(Math.max(...edge) * 1.4);
    // As even all the way round as the ring is: no creases, no steps.
    expect(Math.max(...middle) / Math.min(...middle)).toBeLessThan(1.04);
  });

  it('stays light enough for a phone', () => {
    expect(buildGlyphSolid(disc).indices.length / 3).toBeLessThan(60000);
  });
});
