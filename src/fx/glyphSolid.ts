/**
 * A drawn glyph turned into one closed solid.
 *
 * **It was fourteen flat pictures stacked behind each other**, and seen from the
 * side that is what it looked like: «كانه طبقات مكررة . اريده كانه جسم واحد 3d».
 * This is a real surface instead: a rounded front, a rounded back and the wall
 * between them, sharing their vertices, with nothing inside.
 *
 * How round it is at each point comes from the shape itself. `inflate` solves
 * for the height of a membrane pinned along the outline and blown from below,
 * whose square root is exactly a half circle across a straight stroke. Distance
 * from the edge would have been simpler, and leaves a crease down the middle of
 * every stroke and a star of them at every corner; a membrane has none.
 */

/** Cells along the longer side of the glyph. */
const CELLS = 120;
/** How high each face may rise, and half the straight wall between, over the glyph's height. */
const RISE = 0.095;
const WALL = 0.03;
/** Passes over the membrane, and how far each overshoots to get there sooner. */
const PASSES = 90;
const OVERSHOOT = 1.85;
/** An outline closer to a node than this, in cells, counts as this far. */
const NEAREST = 0.15;

/** What of a `GlyphRaster` the solid is made from. */
export interface SolidSource {
  readonly alpha: Float32Array;
  readonly size: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/** In the raster's own frame: the whole canvas is one unit wide, centred, y up. */
export interface GlyphSolid {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

export function buildGlyphSolid(source: SolidSource): GlyphSolid {
  const { size } = source;
  const alpha = soften(source.alpha, size);
  const tall = Math.max(source.maxY - source.minY, (source.maxX - source.minX) / 2, 1);
  const step = Math.max(source.maxX - source.minX, source.maxY - source.minY, 1) / CELLS;
  const left = source.minX - step * 3;
  const top = source.minY - step * 3;
  const columns = Math.ceil((source.maxX - left) / step) + 4;
  const rows = Math.ceil((source.maxY - top) / step) + 4;

  // How far inside the outline each node is, as coverage above a half.
  const inside = new Float32Array(columns * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < columns; x++) {
      // Never exactly on it, or a cut lands on a node and makes an empty triangle.
      const over = sample(alpha, size, left + x * step, top + y * step) - 0.5;
      inside[y * columns + x] = Math.abs(over) < 1e-3 ? -1e-3 : over;
    }
  }
  // Nothing may touch the border, or the solid would be left open there.
  for (let x = 0; x < columns; x++) inside[x] = inside[(rows - 1) * columns + x] = -0.5;
  for (let y = 0; y < rows; y++) inside[y * columns] = inside[y * columns + columns - 1] = -0.5;

  const membrane = inflate(inside, columns, rows);

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const rise = (RISE * tall) / step;
  const wall = (WALL * tall) / step;
  /** Adds a point to both faces, the back one straight after the front one. */
  const add = (x: number, y: number, z: number, nx: number, ny: number, nz: number): number => {
    const index = positions.length / 3;
    const px = (left + x * step) / size - 0.5;
    const py = 0.5 - (top + y * step) / size;
    const pz = ((wall + z) * step) / size;
    const length = Math.hypot(nx, ny, nz) || 1;
    positions.push(px, py, pz, px, py, -pz);
    // The raster's y runs down and the world's runs up.
    normals.push(nx / length, -ny / length, nz / length, nx / length, -ny / length, -nz / length);
    return index;
  };

  const nodes = new Map<number, number>();
  const node = (x: number, y: number): number => {
    const at = y * columns + x;
    const known = nodes.get(at);
    if (known !== undefined) return known;
    const u = membrane[at] as number;
    const round = Math.sqrt(2 * u);
    // A half circle, eased into a flat top where the stroke is wide.
    const ease = 1 + (round / rise) ** 3;
    const slope = ease ** (-4 / 3);
    const [gx, gy] = gradient(membrane, inside, columns, x, y);
    const made = add(x, y, round / ease ** (1 / 3), -gx * slope, -gy * slope, round);
    nodes.set(at, made);
    return made;
  };

  const cuts = new Map<number, number>();
  /** Where the outline crosses from one node to the next one right or down. */
  const cut = (x: number, y: number, down: boolean): number => {
    const key = (y * columns + x) * 2 + (down ? 1 : 0);
    const known = cuts.get(key);
    if (known !== undefined) return known;
    const a = inside[y * columns + x] as number;
    const b = inside[down ? (y + 1) * columns + x : y * columns + x + 1] as number;
    const t = a / (a - b);
    const cx = down ? x : x + t;
    const cy = down ? y + t : y;
    // Straight out of the stroke, which is the way the wall faces too.
    const px = left + cx * step;
    const py = top + cy * step;
    const reach = Math.max(step * 2, 3);
    const nx = sample(alpha, size, px - reach, py) - sample(alpha, size, px + reach, py);
    const ny = sample(alpha, size, px, py - reach) - sample(alpha, size, px, py + reach);
    const made = add(cx, cy, 0, nx, ny, 0);
    cuts.set(key, made);
    return made;
  };

  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < columns - 1; x++) {
      // Round the cell, starting top left. A corner that is in is a point of the
      // outline, and so is every side the outline crosses.
      const corners = [
        [x, y],
        [x + 1, y],
        [x + 1, y + 1],
        [x, y + 1],
      ] as const;
      const held = corners.map(([cx, cy]) => (inside[cy * columns + cx] as number) > 0);
      const count = held.filter(Boolean).length;
      if (count === 0) continue;
      const sides = [
        () => cut(x, y, false),
        () => cut(x + 1, y, true),
        () => cut(x, y + 1, false),
        () => cut(x, y, true),
      ] as const;

      const emit = (ring: readonly { at: number; cut: boolean }[]): void => {
        for (let i = 1; i < ring.length - 1; i++) {
          const [a, b, c] = [ring[0]!.at, ring[i]!.at, ring[i + 1]!.at];
          indices.push(a, c, b, a + 1, b + 1, c + 1);
        }
        if (count === 4) return;
        for (let i = 0; i < ring.length; i++) {
          const from = ring[i]!;
          const to = ring[(i + 1) % ring.length]!;
          // Only an edge from one crossing to the next is outline.
          if (!from.cut || !to.cut) continue;
          indices.push(from.at, to.at, from.at + 1, to.at, to.at + 1, from.at + 1);
        }
      };

      const diagonal = count === 2 && held[0] === held[2];
      if (diagonal) {
        // Two strokes meeting at a point: kept apart, so no edge has four faces.
        for (let i = 0; i < 4; i++) {
          if (!held[i]) continue;
          const [cx, cy] = corners[i]!;
          emit([
            { at: sides[(i + 3) % 4]!(), cut: true },
            { at: node(cx, cy), cut: false },
            { at: sides[i]!(), cut: true },
          ]);
        }
        continue;
      }
      const ring: { at: number; cut: boolean }[] = [];
      for (let i = 0; i < 4; i++) {
        const [cx, cy] = corners[i]!;
        if (held[i]) ring.push({ at: node(cx, cy), cut: false });
        if (held[i] !== held[(i + 1) % 4]) ring.push({ at: sides[i]!(), cut: true });
      }
      emit(ring);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

/** How far it is from an inside node to the outline, towards an outside one, in cells. */
function reachTo(here: number, there: number): number {
  return there > 0 ? 1 : Math.max(here / (here - there), NEAREST);
}

/** The height of a membrane pinned along the outline and pushed up evenly. */
function inflate(inside: Float32Array, columns: number, rows: number): Float32Array {
  const height = new Float32Array(columns * rows);
  const cells: number[] = [];
  for (let i = 0; i < inside.length; i++) if ((inside[i] as number) > 0) cells.push(i);
  const beside = [1, -1, columns, -columns];
  const weights = new Float32Array(cells.length * 5);
  cells.forEach((at, k) => {
    let sum = 0;
    beside.forEach((offset, side) => {
      const weight = 1 / reachTo(inside[at] as number, inside[at + offset] as number);
      weights[k * 5 + side] = (inside[at + offset] as number) > 0 ? weight : 0;
      sum += weight;
    });
    weights[k * 5 + 4] = sum;
  });
  for (let pass = 0; pass < PASSES; pass++) {
    for (let k = 0; k < cells.length; k++) {
      const at = cells[k] as number;
      const settled =
        (1 +
          (weights[k * 5] as number) * (height[at + 1] as number) +
          (weights[k * 5 + 1] as number) * (height[at - 1] as number) +
          (weights[k * 5 + 2] as number) * (height[at + columns] as number) +
          (weights[k * 5 + 3] as number) * (height[at - columns] as number)) /
        (weights[k * 5 + 4] as number);
      const was = height[at] as number;
      height[at] = Math.max(was + (settled - was) * OVERSHOOT, 0);
    }
  }
  return height;
}

function gradient(
  height: Float32Array,
  inside: Float32Array,
  columns: number,
  x: number,
  y: number,
): [number, number] {
  const at = y * columns + x;
  const here = inside[at] as number;
  const along = (offset: number): number => {
    const ahead = reachTo(here, inside[at + offset] as number);
    const behind = reachTo(here, inside[at - offset] as number);
    return ((height[at + offset] as number) - (height[at - offset] as number)) / (ahead + behind);
  };
  return [along(1), along(columns)];
}

/** Coverage between pixels. */
function sample(alpha: Float32Array, size: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const at = (px: number, py: number): number =>
    px < 0 || py < 0 || px >= size || py >= size ? 0 : (alpha[py * size + px] as number);
  return (
    (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
    (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
  );
}

/** A light blur, so the outline is a curve and not the pixels it was drawn with. */
function soften(alpha: Float32Array, size: number): Float32Array {
  let from = alpha;
  for (const offset of [1, size, 1, size, 1, size]) {
    const to = new Float32Array(from.length);
    for (let i = 0; i < from.length; i++) {
      to[i] = ((from[i - offset] ?? 0) + 2 * (from[i] as number) + (from[i + offset] ?? 0)) / 4;
    }
    from = to;
  }
  return from;
}

/**
 * The light every solid here stands in, for a fragment shader to include.
 *
 * **It stays in the room.** Above and to one side, with a weak one opposite:
 * turning the body moves the shading over it, which is how an eye knows a thing
 * is turning and not being redrawn. `normal` and `eye` are in the world's frame.
 */
export const SOLID_LIGHT = /* glsl */ `
  const vec3 LAMP = vec3(-0.45, 0.8, 0.55);

  float roomShade(vec3 normal) {
    float lit = max(dot(normal, normalize(LAMP)), 0.0);
    float back = max(dot(normal, normalize(vec3(0.6, 0.1, -0.6))), 0.0);
    // Light off the ceiling from above and a little off the table from below.
    float sky = normal.y * 0.5 + 0.5;
    return 0.42 + sky * 0.34 + lit * 0.75 + back * 0.2;
  }

  // A polished surface: one soft highlight and one small sharp one.
  float roomShine(vec3 normal, vec3 eye) {
    float shine = max(dot(normal, normalize(normalize(LAMP) + eye)), 0.0);
    return pow(shine, 90.0) * 0.5 + pow(shine, 14.0) * 0.1;
  }
`;
