import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ParticleField, particleProgress, smoothstep } from './ParticleField';

function shape(count: number, value: number): Float32Array {
  return new Float32Array(count * 3).fill(value);
}

describe('particle timing', () => {
  it('holds a particle still until its stagger delay has passed', () => {
    // Seed 1 waits the full stagger window before it starts moving.
    expect(particleProgress(0.2, 1)).toBe(0);
    expect(particleProgress(0.4, 1)).toBeGreaterThan(0);
  });

  it('starts the earliest particle immediately', () => {
    expect(particleProgress(0.01, 0)).toBeGreaterThan(0);
  });

  it('has every particle arrive exactly at the end of the transition', () => {
    for (const seed of [0, 0.25, 0.5, 0.75, 1]) {
      expect(particleProgress(1, seed)).toBe(1);
    }
  });

  it('eases in and out rather than moving linearly', () => {
    expect(smoothstep(0.5)).toBeCloseTo(0.5, 5);
    expect(smoothstep(0.1)).toBeLessThan(0.1);
    expect(smoothstep(0.9)).toBeGreaterThan(0.9);
  });
});

describe('ParticleField', () => {
  it('builds one point per particle with a morph target and a seed', () => {
    const field = new ParticleField({ count: 128 });

    const geometry = field.object3D.geometry;
    expect(geometry.getAttribute('position').count).toBe(128);
    expect(geometry.getAttribute('aTo').count).toBe(128);
    expect(geometry.getAttribute('aSeed').count).toBe(128);
    field.dispose();
  });

  it('never culls itself, because its positions only exist in the shader', () => {
    const field = new ParticleField({ count: 8 });

    expect(field.object3D.frustumCulled).toBe(false);
    field.dispose();
  });

  it('reports a morph in progress and its completion', () => {
    const field = new ParticleField({ count: 8 });
    field.setShape(shape(8, 0));

    field.morphTo(shape(8, 1), 1);
    expect(field.isMorphing).toBe(true);

    field.update(0.5);
    expect(field.isMorphing).toBe(true);

    field.update(0.6);
    expect(field.isMorphing).toBe(false);
    field.dispose();
  });

  it('starts a new morph from where the cloud actually is, not from the old origin', () => {
    const field = new ParticleField({ count: 8 });
    field.setShape(shape(8, 0));

    field.morphTo(shape(8, 10), 1);
    field.update(0.6); // part-way there
    field.morphTo(shape(8, 20), 1);

    // Captured mid-flight positions sit between the two previous shapes.
    const positions = field.object3D.geometry.getAttribute('position');
    let moved = 0;
    for (let i = 0; i < 8; i++) {
      const x = positions.getX(i);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(10);
      if (x > 0) moved += 1;
    }
    expect(moved).toBeGreaterThan(0);
    field.dispose();
  });

  it('takes the requested time whatever distance the fade covers', () => {
    const field = new ParticleField({ count: 8 });

    // Half of a 0.5 s fade, so half way — and the same would hold for a fade
    // from 0.6 to 0.8, which a fixed rate would finish far too early.
    field.fadeTo(1, 0.5);
    field.update(0.25);
    expect(field.visibleOpacity).toBeCloseTo(0.5, 2);

    field.fadeTo(0.6, 0.5);
    field.update(0.25);
    expect(field.visibleOpacity).toBeCloseTo(0.55, 2);
    field.update(0.3);
    expect(field.visibleOpacity).toBeCloseTo(0.6, 5);

    field.fadeTo(1, 0.5);
    field.update(0.25);
    expect(field.visibleOpacity).toBeCloseTo(0.8, 2);

    field.update(0.3);
    expect(field.visibleOpacity).toBe(1);
    expect(field.object3D.visible).toBe(true);

    field.fadeTo(0, 0.5);
    field.update(0.6);
    expect(field.visibleOpacity).toBe(0);
    expect(field.object3D.visible).toBe(false);
    field.dispose();
  });

  it('carries drift and ripple settings through to the shader', () => {
    const field = new ParticleField({ count: 8 });
    const uniforms = (
      field.object3D.material as unknown as { uniforms: Record<string, { value: number }> }
    ).uniforms;

    field.setDrift(0.014, 0.5);
    field.setWave(0.006, 14, 0.7);

    expect(uniforms['uDrift']?.value).toBe(0.014);
    expect(uniforms['uDriftSpeed']?.value).toBe(0.5);
    expect(uniforms['uWave']?.value).toBe(0.006);
    expect(uniforms['uWaveScale']?.value).toBe(14);
    field.dispose();
  });

  /**
   * GLSL has no shadowing: declaring a name twice in one scope fails the whole
   * program, three.js logs it instead of throwing, and the effect silently
   * disappears with a perfectly healthy draw call behind it. Exactly that
   * shipped once — two different quantities both called `drift`.
   */
  it('declares every local in the vertex shader exactly once', () => {
    const field = new ParticleField({ count: 4 });
    const source = (field.object3D.material as unknown as { vertexShader: string }).vertexShader;
    const body = source.slice(source.indexOf('void main()'));

    const declared = [...body.matchAll(/^\s*(?:float|int|bool|vec[234]|mat[234])\s+(\w+)\s*[=;]/gm)]
      .map((match) => match[1]);
    const duplicated = declared.filter((name, index) => declared.indexOf(name) !== index);

    expect(duplicated).toEqual([]);
    field.dispose();
  });

  it('setShape places particles with no transition', () => {
    const field = new ParticleField({ count: 4 });

    field.setShape(shape(4, 3));

    expect(field.isMorphing).toBe(false);
    expect(field.object3D.geometry.getAttribute('position').getX(0)).toBe(3);
    field.dispose();
  });
});

/**
 * The smear a flying grain leaves, and the two ways it can be got wrong.
 *
 * Nothing here renders: jsdom has no GL, and a test that builds the material
 * and reads a pixel is not available at any price. What *is* available is the
 * shader's own text, and the two mistakes worth guarding are both visible in
 * it and invisible on screen:
 *
 *  - **Stretching the wrong axis.** Multiply the along-path coordinate instead
 *    of the across-path one and every grain gets *fatter* while it flies. That
 *    does not look like a bug; it looks like someone turned the dust up.
 *  - **The two ends disagreeing.** The vertex shader grows the quad and the
 *    fragment shader squeezes it back. They share one number. Change it in one
 *    place and the dust is permanently too thin or too thick — again, not a
 *    crash, just a cloud that is subtly wrong and stays that way.
 */
const SOURCE = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'ParticleField.ts'),
  'utf8',
);

describe('the streak a flying grain leaves', () => {
  it('is on by default, and can be turned off completely', () => {
    const streaking = new ParticleField({ count: 8 });
    const plain = new ParticleField({ count: 8, streak: 0 });

    const uniform = (field: ParticleField): number =>
      (field.object3D.material as unknown as { uniforms: Record<string, { value: number }> })
        .uniforms['uStreak']!.value;

    expect(uniform(streaking)).toBeGreaterThan(0);
    // Zero is not «a bit less»: at zero the fragment shader's `grow` is exactly
    // 1 and the maths reduces to what was there before streaking existed.
    expect(uniform(plain)).toBe(0);
    streaking.dispose();
    plain.dispose();
  });

  it('stretches along the path and squeezes across it, not the other way round', () => {
    expect(SOURCE).toContain('vec2(dot(raw, vStreakDir), dot(raw, across) * grow)');
  });

  it('grows the quad by exactly what the fragment shader divides back out', () => {
    const grown = /gl_PointSize = [^;]*\* \(1\.0 \+ stretch \* ([\d.]+)\)/.exec(SOURCE)?.[1];
    const squeezed = /float grow = 1\.0 \+ vStretch \* ([\d.]+);/.exec(SOURCE)?.[1];

    expect(grown).toBeDefined();
    expect(squeezed).toBeDefined();
    expect(grown).toBe(squeezed);
  });
});
