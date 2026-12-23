import { describe, expect, it } from 'vitest';
import { Object3D } from 'three';
import { WindBuffet } from './WindBuffet';

const blow = (buffet: WindBuffet, strength: number, seconds: number, step = 1 / 60): void => {
  for (let t = 0; t < seconds; t += step) {
    buffet.setWind(strength);
    buffet.update(step);
  }
};

describe('the dog braced against a breath', () => {
  it('leans away and stands up again when the breath stops', () => {
    const dog = new Object3D();
    const buffet = new WindBuffet(dog);

    blow(buffet, 1, 0.6);
    expect(buffet.bracing).toBeGreaterThan(0.8);
    expect(Math.abs(dog.rotation.x)).toBeGreaterThan(0.1);

    blow(buffet, 0, 3);
    expect(buffet.bracing).toBeLessThan(0.05);
    expect(Math.abs(dog.rotation.x)).toBeLessThan(0.02);
  });

  it('never touches the way it is facing', () => {
    // `y` is the direction the dog is pointed, and travel writes it every
    // frame it is walking. A brace that wrote it would turn a dog mid-stride.
    const dog = new Object3D();
    dog.rotation.y = 1.2;
    const buffet = new WindBuffet(dog);

    blow(buffet, 1, 1);

    expect(dog.rotation.y).toBe(1.2);
  });

  it('is shoved about rather than held at a tidy angle', () => {
    // A lean that does not move is a pose. Wind gusts.
    const dog = new Object3D();
    const buffet = new WindBuffet(dog);
    blow(buffet, 1, 1);

    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      buffet.setWind(1);
      buffet.update(1 / 60);
      seen.push(dog.rotation.x);
    }
    const spread = Math.max(...seen) - Math.min(...seen);
    expect(spread).toBeGreaterThan(0.02);
  });

  it('braces from wherever the model stands, not from flat', () => {
    const dog = new Object3D();
    dog.rotation.x = 0.3;
    dog.rotation.z = -0.2;
    const buffet = new WindBuffet(dog);

    buffet.release();

    expect(dog.rotation.x).toBeCloseTo(0.3, 5);
    expect(dog.rotation.z).toBeCloseTo(-0.2, 5);
  });

  it('refuses a breath louder than a breath can be', () => {
    const dog = new Object3D();
    const buffet = new WindBuffet(dog);

    blow(buffet, 40, 1);

    expect(buffet.bracing).toBeLessThanOrEqual(1);
  });
});
