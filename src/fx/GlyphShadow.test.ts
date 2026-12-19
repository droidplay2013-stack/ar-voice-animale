import { describe, expect, it } from 'vitest';
import type { Mesh, MeshBasicMaterial } from 'three';
import { GlyphShadow } from './GlyphShadow';

/** The patch on the table, by name rather than by position in the group. */
function patch(shadow: GlyphShadow): MeshBasicMaterial {
  const mesh = shadow.object3D.getObjectByName('glyph-shadow') as Mesh;
  return mesh.material as MeshBasicMaterial;
}

describe('the shadow waits for something to cast it', () => {
  it('deepens as the letter above it becomes solid', () => {
    const shadow = new GlyphShadow();

    shadow.show(0.1);
    shadow.followGem(0, 1, 0);
    shadow.update(0.2);
    const faint = patch(shadow).opacity;

    // Dust gathering into a shape blocks nothing, so a full-strength shadow
    // beneath it is a shadow cast by air. The floor going dark is what says the
    // thing above it has become a thing — the most ordinary and most convincing
    // move a real object makes.
    shadow.followGem(0, 1, 1);
    shadow.update(0.2);

    expect(patch(shadow).opacity).toBeGreaterThan(faint);
    shadow.dispose();
  });

  it('never vanishes entirely, so the dust is never unmoored', () => {
    const shadow = new GlyphShadow();

    shadow.show(0.1);
    shadow.followGem(0, 1, 0);
    shadow.update(0.2);

    // The dust is gathering *somewhere*, and a cloud with no mark under it at
    // all floats. A quarter strength says where without claiming mass.
    expect(patch(shadow).opacity).toBeGreaterThan(0);
    shadow.dispose();
  });

  it('assumes a solid letter when nobody says otherwise', () => {
    const shadow = new GlyphShadow();

    // followGem had two arguments for the whole of this project's life. The
    // third defaults to solid so an old caller gets the shadow it always got.
    shadow.show(0.1);
    shadow.followGem(0, 1);
    shadow.update(0.2);
    const assumed = patch(shadow).opacity;

    shadow.followGem(0, 1, 1);
    shadow.update(0.2);

    expect(patch(shadow).opacity).toBe(assumed);
    shadow.dispose();
  });
});
