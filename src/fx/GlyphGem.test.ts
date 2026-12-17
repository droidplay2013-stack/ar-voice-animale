import { describe, expect, it } from 'vitest';
import type { Color, InstancedMesh, Mesh, ShaderMaterial } from 'three';
import { GlyphGem, JEWELS } from './GlyphGem';
import { GlyphShadow } from './GlyphShadow';

describe('GlyphGem', () => {
  it('reports failure instead of showing an empty stone', () => {
    const gem = new GlyphGem();

    // The test environment has no 2D canvas, so there is nothing to rasterise.
    // The caller keeps whatever it had rather than being handed a blank quad.
    expect(gem.cut('ا')).toBe(false);
    expect(gem.raster).toBeUndefined();
    gem.dispose();
  });

  it('stays hidden until it is shown', () => {
    const gem = new GlyphGem();

    gem.update(1);

    // The dust gathers into the shape first; the solid appears inside it only
    // once it is being held, so the child never sees a swap.
    expect(gem.isShowing).toBe(false);
    gem.dispose();
  });

  it('fades in and out on its own clock', () => {
    const gem = new GlyphGem();

    gem.show(0.5);
    expect(gem.isShowing).toBe(true);
    gem.update(1);
    gem.hide(0.5);

    expect(gem.isShowing).toBe(false);
    gem.dispose();
  });
});

describe('GlyphShadow', () => {
  it('does nothing without a shape to cast', () => {
    const shadow = new GlyphShadow();

    expect(shadow.cut(undefined)).toBe(false);
    shadow.dispose();
  });

  it('lies flat on the surface rather than standing up in it', () => {
    const shadow = new GlyphShadow();
    const mesh = shadow.object3D.children[0];

    // A shadow that stands upright is not a shadow, it is a second letter.
    expect(mesh?.rotation.x).toBeCloseTo(-Math.PI / 2);
    shadow.dispose();
  });
});

describe('GlyphGem stones', () => {
  /** Reads the shader uniforms the way the GPU would, through the mesh. */
  function uniforms(gem: GlyphGem): Record<string, { value: unknown }> {
    const mesh = gem.object3D.children[0] as Mesh;
    return (mesh.material as ShaderMaterial).uniforms;
  }

  it('cuts a different stone for each shape in turn', () => {
    const gem = new GlyphGem();
    const seen = new Set<number>();

    for (let i = 0; i < JEWELS.length; i++) {
      gem.setJewel(i);
      seen.add((uniforms(gem)['uCore']!.value as Color).getHex());
    }

    // Six letters must be six jewels. If the palette were ever wired up so that
    // every shape got the same stone, this collapses to a single entry.
    expect(seen.size).toBe(JEWELS.length);
    gem.dispose();
  });

  it('wraps round the palette rather than running off the end of it', () => {
    const gem = new GlyphGem();

    gem.setJewel(0);
    const first = (uniforms(gem)['uCore']!.value as Color).getHex();
    gem.setJewel(JEWELS.length);

    // The counter only ever climbs, so a child on their seventh shape must get
    // the first stone again and not an undefined one.
    expect((uniforms(gem)['uCore']!.value as Color).getHex()).toBe(first);
    gem.dispose();
  });

  it('keeps the transparency dial inside what it can mean', () => {
    const gem = new GlyphGem();

    gem.setTransparency(4);
    expect(uniforms(gem)['uGlass']!.value).toBe(1);
    gem.setTransparency(-2);

    // The slider is a child-facing control; a negative or over-unity value here
    // makes the shader add light rather than remove it.
    expect(uniforms(gem)['uGlass']!.value).toBe(0);
    gem.dispose();
  });
});

describe('the stone reacting to the child', () => {
  /** The mesh carries the size and the hop; the group stays where it was put. */
  function mesh(gem: GlyphGem): Mesh {
    return gem.object3D.children[0] as Mesh;
  }

  it('swells with the cheer and settles back down', () => {
    const gem = new GlyphGem();
    gem.setExcitement(1);

    for (let i = 0; i < 120; i++) gem.update(1 / 60);
    const loud = gem.swell;
    gem.setExcitement(0);
    for (let i = 0; i < 120; i++) gem.update(1 / 60);

    // A shout is a dial the child holds, not a switch: louder is bigger,
    // quieter is smaller, continuously. Both directions have to work.
    expect(loud).toBeGreaterThan(1.4);
    expect(gem.swell).toBeCloseTo(1, 1);
    gem.dispose();
  });

  it('refuses a cheer louder than a cheer can be', () => {
    const settle = (level: number): number => {
      const gem = new GlyphGem();
      gem.setExcitement(level);
      for (let i = 0; i < 240; i++) gem.update(1 / 60);
      const swell = gem.swell;
      gem.dispose();
      return swell;
    };

    // Compared against a full cheer rather than against a number. The level
    // arrives from a microphone eventually, and microphones report whatever
    // they like; the rule is that anything past full *is* full. Written as a
    // fixed bound this test had to be edited every time the effect was tuned,
    // which makes it a record of the constant rather than a check on it.
    expect(settle(50)).toBeCloseTo(settle(1), 5);
  });

  it('hops and comes back down to rest', () => {
    const gem = new GlyphGem();
    gem.jump();

    gem.update(1 / 60);
    const rising = gem.liftHeight;
    for (let i = 0; i < 120; i++) gem.update(1 / 60);

    expect(rising).toBeGreaterThan(0);
    // It stops dead on the surface rather than bouncing: a letter that bounces
    // reads as rubber, and this one is meant to read as stone.
    expect(gem.liftHeight).toBe(0);
    gem.dispose();
  });

  it('cannot be flung off the table by hammering the button', () => {
    const gem = new GlyphGem();

    const peak = (claps: number): number => {
      const one = new GlyphGem();
      for (let i = 0; i < claps; i++) one.jump(1.6);
      let highest = 0;
      for (let i = 0; i < 120; i++) {
        one.update(1 / 60);
        highest = Math.max(highest, one.liftHeight);
      }
      one.dispose();
      return highest;
    };

    // An excited child will hammer it. Forty claps must reach exactly as high
    // as one — stated against the single clap rather than a fixed height, so
    // tuning the hop cannot quietly turn this into a test of nothing.
    expect(peak(40)).toBeCloseTo(peak(1), 5);
    gem.dispose();
  });

  it('keeps the glyph centred as it grows', () => {
    const gem = new GlyphGem();
    const before = mesh(gem).position.x;

    gem.setExcitement(1);
    for (let i = 0; i < 120; i++) gem.update(1 / 60);

    // The rest offset centres the glyph on its quad, so it has to scale with
    // the quad — otherwise the letter slides sideways as it swells.
    expect(Math.sign(mesh(gem).position.x)).toBe(Math.sign(before));
    gem.dispose();
  });
});

describe('what the shadow is told', () => {
  it('reports the size it has reached, not the one it was asked for', () => {
    const gem = new GlyphGem();

    gem.setExcitement(1);
    gem.update(1 / 60);

    // One frame in, the stone has barely begun to grow. The shadow follows this
    // number; reporting the target would snap the shadow to full size while the
    // stone above it was still easing there.
    expect(gem.swell).toBeLessThan(1.2);
    expect(gem.swell).toBeGreaterThan(1);
    gem.dispose();
  });
});

describe('the stone has a side', () => {
  it('is a stack, not a single plane', () => {
    const gem = new GlyphGem();
    const mesh = gem.object3D.children[0] as InstancedMesh;

    // The bevel recovers a *lit* edge from a flat picture, which is most of
    // what says "carved" — but not depth. Moving the phone left the old stone
    // unchanged, and in AR that is the tell: parallax is how an eye decides
    // that something is really there.
    expect(mesh.isInstancedMesh).toBe(true);
    expect(mesh.count).toBeGreaterThan(4);
    expect(mesh.geometry.getAttribute('aLayer')).toBeDefined();
    gem.dispose();
  });

  it('draws back to front, with the face last', () => {
    const gem = new GlyphGem();
    const mesh = gem.object3D.children[0] as InstancedMesh;
    const layer = mesh.geometry.getAttribute('aLayer');

    // The stone is transparent and writes no depth — it has to be, for the
    // glass — so the layers blend in draw order and nothing sorts them. Drawn
    // front-first, thirteen darker copies land over the bright face and the
    // letter turns to soot. That is what the first build looked like.
    expect(layer.getX(0)).toBe(1);
    expect(layer.getX(layer.count - 1)).toBe(0);
    gem.dispose();
  });

  it('keeps the depth in metres as the stone swells', () => {
    const gem = new GlyphGem({ height: 0.2 });
    const material = (gem.object3D.children[0] as InstancedMesh)
      .material as ShaderMaterial;

    gem.setExcitement(0);
    gem.update(1 / 60);
    const resting = material.uniforms['uThickness']!.value as number;

    gem.setExcitement(1);
    for (let i = 0; i < 120; i++) gem.update(1 / 60);
    const swollen = material.uniforms['uThickness']!.value as number;

    // The shader offsets in the mesh's own space, which the scale multiplies.
    // Without dividing it out a stone that grows also grows *thicker*, and the
    // depth stops being the measurement it claims to be.
    expect(swollen).toBeLessThan(resting);
    gem.dispose();
  });
});

describe('the turn a snap asks for', () => {
  it('goes all the way round and comes back to front', () => {
    const gem = new GlyphGem();
    gem.twirl();

    let turned = 0;
    for (let i = 0; i < 60; i++) {
      gem.update(1 / 60);
      turned = Math.max(turned, Math.abs(gem.object3D.children[0]?.rotation.y ?? 0));
    }

    // Most of a full turn seen along the way…
    expect(turned).toBeGreaterThan(Math.PI);
    gem.dispose();
  });

  it('finishes facing the way it started', () => {
    const gem = new GlyphGem();
    gem.twirl();
    for (let i = 0; i < 90; i++) gem.update(1 / 60);

    // …and ends square to the room. A letter left at an angle is a letter the
    // child now has to read around for the rest of the round.
    expect(gem.spinProgress).toBe(0);
    expect(gem.object3D.children[0]?.rotation.y ?? 0).toBe(0);
    gem.dispose();
  });

  it('ignores a second snap while it is still turning', () => {
    const gem = new GlyphGem();
    gem.twirl();
    for (let i = 0; i < 10; i++) gem.update(1 / 60);
    const partway = gem.spinProgress;

    gem.twirl();
    gem.update(1 / 60);

    // A child snapping repeatedly should see the turn finish, not a letter
    // juddering between restarts.
    expect(gem.spinProgress).toBeGreaterThan(partway);
    gem.dispose();
  });
});


describe('the lean a breath asks for', () => {
  const tilt = (gem: GlyphGem): number => gem.object3D.children[0]?.rotation.z ?? 0;

  it('tips over while the breath lasts and rights itself after', () => {
    const gem = new GlyphGem();

    gem.lean(1);
    for (let i = 0; i < 60; i++) gem.update(1 / 60);
    const over = Math.abs(tilt(gem));
    // Unmistakable at arm's length. A breath that moved only the dust and the
    // genie read as the same gesture as a whistle, which is what was reported.
    expect(over).toBeGreaterThan(0.2);
    expect(gem.shapeLean).toBeGreaterThan(0.8);

    gem.lean(0);
    for (let i = 0; i < 180; i++) gem.update(1 / 60);

    // And square to the room again, like the snap's turn: a letter left at an
    // angle is one the child has to read around for the rest of the round.
    expect(Math.abs(tilt(gem))).toBeLessThan(0.02);
    gem.dispose();
  });

  it('harder means further over, continuously', () => {
    const gem = new GlyphGem();

    gem.lean(0.3);
    for (let i = 0; i < 60; i++) gem.update(1 / 60);
    const gentle = Math.abs(tilt(gem));

    gem.lean(1);
    for (let i = 0; i < 60; i++) gem.update(1 / 60);

    // A level, not a switch: this is the whole reason the effect teaches
    // anything, and the reason the button that drives it ramps.
    expect(Math.abs(tilt(gem))).toBeGreaterThan(gentle * 1.5);
    gem.dispose();
  });

  it('leans on a different axis from the lift, so neither swallows the other', () => {
    const gem = new GlyphGem();

    gem.hover(1);
    gem.lean(1);
    for (let i = 0; i < 60; i++) gem.update(1 / 60);

    // A whistle lifts and a breath tips. Both at once must give both, or one
    // of the two sustained effects is invisible whenever the other is running.
    expect(gem.hoverHeight).toBeGreaterThan(0.05);
    expect(Math.abs(tilt(gem))).toBeGreaterThan(0.2);
    gem.dispose();
  });

  it('refuses a breath harder than a breath can be', () => {
    const gem = new GlyphGem();

    gem.lean(4);
    for (let i = 0; i < 120; i++) gem.update(1 / 60);

    expect(gem.shapeLean).toBeLessThanOrEqual(1);
    gem.lean(-2);
    for (let i = 0; i < 180; i++) gem.update(1 / 60);
    expect(gem.shapeLean).toBeGreaterThanOrEqual(0);
    gem.dispose();
  });
});
