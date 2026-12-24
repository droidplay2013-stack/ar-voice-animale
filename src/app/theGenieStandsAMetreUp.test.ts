import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { comingGap, fitDogScene, MOST_GUIDE_HEIGHT, type DogSceneFit } from '@/ar/dogScene';
import { roomAbove, roomAcross, sceneScaleForLetters } from '@/ar/placement';
import { GUIDE_LOCAL_HEIGHT } from '@/fx/IntroShow';

/**
 * Where the dog's scene stands in what the phone can see.
 *
 * «فوفو يظهر عاليا جدا. اجعله على بعد متر عن الأرض» — and then, once it was a
 * metre everywhere, «لا زال تموضع المشهد غير مريح وكبير وعالي»: a metre above a
 * desk is not in the picture of a phone pointed at the desk. So the metre is a
 * ceiling, and these ask the question that matters instead: is he on the screen.
 */
const LIMITS = { min: 0.3, max: 4 };
const DOG = 0.55;

/** An upright phone held at `eye`, looking at a spot `ahead` of it. */
function phoneAt(eye: number, ahead: number, surface: number, aspect = 9 / 19.5) {
  const camera = new PerspectiveCamera(65, aspect, 0.01, 50);
  const spot = new Vector3(0, surface, -ahead);
  camera.position.set(0, eye, 0);
  camera.lookAt(spot);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
  return { camera, spot, distance: camera.position.distanceTo(spot), limits: LIMITS };
}

const desk = () => phoneAt(1.15, 0.7, 0.75);
const floor = () => phoneAt(1.3, 2, 0);

/** How high up the picture a point above the spot is: 0 middle, 1 top edge. */
function up(place: ReturnType<typeof phoneAt>, height: number): number {
  return place.spot.clone().setY(place.spot.y + height).project(place.camera).y;
}

/** How far above the spot the genie's face really is, in metres. */
const faceHeight = (fit: DogSceneFit) =>
  fit.scene * (fit.rise + GUIDE_LOCAL_HEIGHT * fit.show);

describe('the dog’s scene fits the picture', () => {
  it.each([
    ['a desk', desk],
    ['a floor', floor],
  ])('keeps the genie and the whole dog on the screen over %s', (_name, where) => {
    const place = where();
    const fit = fitDogScene({ ...place, dogHeight: DOG });

    expect(up(place, faceHeight(fit)), 'the genie’s face').toBeLessThan(0.75);
    expect(up(place, DOG * fit.scene), 'the top of the dog').toBeLessThanOrEqual(0.66);
  });

  it('never hangs him more than a metre above the spot', () => {
    // Far enough off that the picture alone would allow a good deal more.
    const place = phoneAt(1.3, 3.8, 0);
    expect(roomAbove(place.camera, place.spot, 0.5)).toBeGreaterThan(MOST_GUIDE_HEIGHT);
    const fit = fitDogScene({ ...place, dogHeight: DOG });
    expect(faceHeight(fit)).toBeCloseTo(1, 3);
  });

  it('makes the dog smaller on a desk than on a floor', () => {
    const small = fitDogScene({ ...desk(), dogHeight: DOG }).scene;
    const real = fitDogScene({ ...floor(), dogHeight: DOG }).scene;
    expect(small).toBeLessThan(real);
    expect(real).toBeGreaterThan(0.9);
  });

  it('leaves a size somebody chose alone, and still fits the height', () => {
    const place = desk();
    const chosen = { scene: 1.4, show: 0.6 };
    const fit = fitDogScene({ ...place, dogHeight: DOG, chosen });
    expect(fit.scene).toBe(1.4);
    expect(fit.show).toBe(0.6);
    expect(Number.isFinite(fit.rise)).toBe(true);
  });
});

describe('measuring the picture', () => {
  it('finds the height that lands exactly where it was asked to', () => {
    const place = desk();
    expect(up(place, roomAbove(place.camera, place.spot, 0.5))).toBeCloseTo(0.5, 5);
  });

  it('finds the width that reaches from one edge to the other', () => {
    const place = desk();
    const width = roomAcross(place.camera, place.spot, 0.15);
    const edge = new Vector3(width / 2, place.spot.y + 0.15, place.spot.z).project(place.camera);
    expect(edge.x).toBeCloseTo(1, 5);
  });

  it('grows the letters on a far floor, and never past the edges of the glass', () => {
    // «في باقي الفقرات التموضع يكون احيانا صغير جدا».
    const near = desk();
    const far = floor();
    const size = (p: ReturnType<typeof phoneAt>) =>
      sceneScaleForLetters(p.camera, p.spot, p.distance, p.limits);
    expect(size(far)).toBeGreaterThan(size(near));
    for (const p of [near, far]) {
      expect(size(p) * 0.6).toBeLessThanOrEqual(roomAcross(p.camera, p.spot, 0.15) + 1e-9);
    }
  });
});

describe('«تعال»', () => {
  it('brings him nearer without walking him out of the picture', () => {
    expect(comingGap(2)).toBeLessThan(2);
    expect(comingGap(2)).toBeGreaterThan(1);
    // And from close by he does not end up under the phone.
    expect(comingGap(0.5)).toBeGreaterThanOrEqual(0.7);
  });
});
