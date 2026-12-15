import { describe, expect, it } from 'vitest';
import { GlyphHologram } from './GlyphHologram';

/**
 * The hologram cannot be cut in this environment — jsdom has no 2D canvas — so
 * these cover what does not need one: the motion table, and the promise that a
 * failed cut leaves the caller with something to fall back to.
 */
describe('GlyphHologram', () => {
  it('reports a failed cut instead of showing an empty projection', () => {
    const holo = new GlyphHologram();

    // No canvas here, so this is the real path on any host without one. The
    // quiz reads the result and falls back to dust rather than showing nothing.
    expect(holo.cut('🐰', 'hop')).toBe(false);
    expect(holo.currentRaster).toBeUndefined();
    holo.dispose();
  });

  it('stays hidden until it is shown', () => {
    const holo = new GlyphHologram();

    holo.update(1 / 60);

    expect(holo.isShowing).toBe(false);
    holo.dispose();
  });

  it('carries a light pool as well as the picture', () => {
    const holo = new GlyphHologram();

    // A hologram casts no shadow, so the pool is the only thing tying it to the
    // surface. Without it a hovering picture reads as pasted on the camera.
    const names = holo.object3D.children.flatMap((child) =>
      child.name ? [child.name] : child.children.map((grand) => grand.name),
    );
    expect(names).toContain('hologram-pool');
    expect(names).toContain('glyph-hologram');
    holo.dispose();
  });

  it('survives being updated and disposed without ever being cut', () => {
    const holo = new GlyphHologram();
    holo.show();
    for (let i = 0; i < 60; i++) holo.update(1 / 60);
    expect(() => holo.dispose()).not.toThrow();
  });
});
