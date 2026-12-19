import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LinearFilter, LinearMipmapLinearFilter, Texture } from 'three';
import { filterForARMovement } from './textureQuality';

/**
 * One filtering policy, and a scanner that keeps it one.
 *
 * Every canvas texture in this project was set up by hand and every one of them
 * turned mipmapping off, because `minFilter = LinearFilter` is what the three
 * examples show and nothing ever said it was wrong. It is wrong *here*
 * specifically: the camera in this game is a phone in a child's hand, so every
 * texture is minified and re-minified constantly, and the letters fizzed.
 *
 * The fix is one line each. Keeping it one line each is the part that needs a
 * test: the next texture somebody adds will be written the same way the last
 * six were unless something fails when it is.
 */
const FX = join(process.cwd(), 'src', 'fx');

function sources(): { file: string; body: string }[] {
  return readdirSync(FX)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => ({ file: name, body: readFileSync(join(FX, name), 'utf8') }));
}

describe('how canvas textures are filtered', () => {
  it('asks for mipmaps and for anisotropy, never one without the other', () => {
    // Mipmaps alone trade the crawl for a smear at a glancing angle, which on
    // a desk is most angles. Either on its own is a different fault.
    const texture = new Texture();

    filterForARMovement(texture);

    expect(texture.minFilter).toBe(LinearMipmapLinearFilter);
    expect(texture.magFilter).toBe(LinearFilter);
    expect(texture.anisotropy).toBeGreaterThan(1);
    texture.dispose();
  });

  it('is the only place in src/fx that turns mipmapping off', () => {
    const offences = sources()
      .filter(({ file }) => file !== 'textureQuality.ts')
      .filter(({ body }) => /minFilter\s*=\s*LinearFilter/.test(body))
      .map(({ file }) => file);

    // `LinearFilter` as a *minification* filter is the whole bug. As a
    // magnification filter it is correct and this does not touch it.
    expect(offences).toEqual([]);
  });

  it('is reached by every file that builds a canvas texture', () => {
    const missing = sources()
      .filter(({ body }) => body.includes('new CanvasTexture('))
      .filter(({ body }) => !body.includes('filterForARMovement('))
      .map(({ file }) => file);

    expect(missing).toEqual([]);
  });
});
