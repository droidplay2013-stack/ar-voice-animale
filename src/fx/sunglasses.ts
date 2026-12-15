/**
 * The genie's party sunglasses, drawn rather than assembled.
 *
 * The first version was two dark circles and a bar — three meshes, and it read
 * as three meshes: flat discs stuck on a face. Glasses are mostly *highlights*,
 * and highlights are curves and gradients, which a canvas draws and primitive
 * geometry cannot.
 *
 * One texture on one quad, so it also costs less than the three meshes did.
 */

/** Drawn at this size and scaled down; the lenses need the curve resolution. */
const RESOLUTION = 512;

/** The lens tint, left to right. Warm to cool reads as glass catching a room. */
const TINT_LEFT = '#ff4fa3';
const TINT_RIGHT = '#3fd0ff';

export interface SunglassesArt {
  readonly canvas: HTMLCanvasElement;
  /** Width divided by height, so the quad can match without distortion. */
  readonly aspect: number;
}

/**
 * Draws a pair of colourful lenses with a bridge and a highlight streak.
 *
 * Returns nothing where there is no canvas — the test environment, and any
 * host without 2D drawing. The caller shows no glasses rather than failing.
 */
export function drawSunglasses(): SunglassesArt | undefined {
  const canvas = document.createElement('canvas');
  const width = RESOLUTION;
  const height = Math.round(RESOLUTION * 0.42);
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d');
  if (!context) return undefined;

  const lensWidth = width * 0.4;
  const lensHeight = height * 0.62;
  const centreY = height * 0.5;
  const gap = width * 0.06;
  const leftX = width * 0.5 - gap / 2 - lensWidth;
  const rightX = width * 0.5 + gap / 2;

  /** A lens is a rounded rectangle: squarer than a circle, which reads modern. */
  const lensPath = (x: number): Path2D => {
    const path = new Path2D();
    const radius = lensHeight * 0.42;
    path.roundRect(x, centreY - lensHeight / 2, lensWidth, lensHeight, radius);
    return path;
  };

  // ---- the bridge, drawn first so the lenses sit over its ends --------------
  context.strokeStyle = '#f6f8ff';
  context.lineWidth = height * 0.075;
  context.lineCap = 'round';
  context.beginPath();
  context.moveTo(leftX + lensWidth * 0.94, centreY - lensHeight * 0.16);
  context.quadraticCurveTo(width * 0.5, centreY - lensHeight * 0.34, rightX + lensWidth * 0.06, centreY - lensHeight * 0.16);
  context.stroke();

  for (const [x, tint] of [
    [leftX, TINT_LEFT],
    [rightX, TINT_RIGHT],
  ] as const) {
    const path = lensPath(x);

    // The glass itself: the tint at the top fading to near-black at the
    // bottom, which is what a tinted lens actually does with a lit room.
    const glass = context.createLinearGradient(x, centreY - lensHeight / 2, x, centreY + lensHeight / 2);
    glass.addColorStop(0, tint);
    glass.addColorStop(0.55, '#241633');
    glass.addColorStop(1, '#0d0a18');
    context.fillStyle = glass;
    context.fill(path);

    // A diagonal streak across the upper half. This single stroke is what
    // turns a dark shape into something the eye reads as *glass*.
    context.save();
    context.clip(path);
    const streak = context.createLinearGradient(x, centreY - lensHeight / 2, x + lensWidth * 0.8, centreY);
    streak.addColorStop(0, 'rgba(255,255,255,0.85)');
    streak.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = streak;
    context.beginPath();
    context.moveTo(x, centreY - lensHeight * 0.5);
    context.lineTo(x + lensWidth * 0.62, centreY - lensHeight * 0.5);
    context.lineTo(x + lensWidth * 0.16, centreY + lensHeight * 0.5);
    context.lineTo(x, centreY + lensHeight * 0.5);
    context.closePath();
    context.fill();
    context.restore();

    // A bright rim, brightest along the top edge where a frame catches light.
    context.strokeStyle = '#ffffff';
    context.lineWidth = height * 0.055;
    context.stroke(path);
  }

  return { canvas, aspect: width / height };
}
