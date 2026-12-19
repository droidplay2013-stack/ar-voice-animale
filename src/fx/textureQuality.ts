import { LinearFilter, LinearMipmapLinearFilter, type Texture } from 'three';

/**
 * How every canvas texture in this project should be filtered, in one place.
 *
 * **What it was, and why it fizzed.** Each of these textures was set up by
 * hand, and all of them the same way: `minFilter = LinearFilter`, which turns
 * mipmapping off. On a desk that is wrong in a way that is easy to miss and
 * impossible to unsee. A glyph rasterised at 256 texels is *magnified* when a
 * child leans towards the table and *minified* the moment they lean back, and
 * minifying with plain bilinear samples four texels out of hundreds — so the
 * edge of a letter crawls and sparkles with every small movement of a handheld
 * phone. It is the single most AR-specific rendering fault in the project,
 * because on a desktop, where the camera does not move, it never appears.
 *
 * Mipmaps alone trade that crawl for a smear at a glancing angle, which on a
 * desk is most angles — so anisotropy comes with them, always. three clamps the
 * value to whatever the device actually supports, so asking for more than the
 * hardware has is safe and asking for it here costs nothing.
 *
 * **Not for a texture that is re-uploaded.** Every mipmap chain is rebuilt on
 * upload, so a canvas rewritten per frame would pay for the whole pyramid every
 * frame. Nothing in this project does that — the canvases here are drawn once
 * and kept — but a future one that does should keep `LinearFilter` and say why.
 */
export function filterForARMovement(texture: Texture): void {
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  // Four, not sixteen. The gain is steep to about four and shallow after it,
  // and the cost is per sample on surfaces that are already being blended.
  texture.anisotropy = 4;
}
