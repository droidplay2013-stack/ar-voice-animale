import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

/**
 * The stone itself, found by name.
 *
 * **Not `children[0]`, which is what every one of these tests used to say.**
 * The group gained the glow quad in front of the stack and ten tests started
 * reading uniforms off a mesh that has none — the same mistake `GuideCharacter`
 * records having made once already, which is why both meshes here are named.
 */
function stone(gem: GlyphGem): Mesh {
  return gem.object3D.getObjectByName('glyph-gem') as Mesh;
}

/** And the light it throws, likewise. */
function spill(gem: GlyphGem): Mesh {
  return gem.object3D.getObjectByName('glyph-gem-glow') as Mesh;
}

describe('GlyphGem stones', () => {
  /** Reads the shader uniforms the way the GPU would, through the mesh. */
  function uniforms(gem: GlyphGem): Record<string, { value: unknown }> {
    return (stone(gem).material as ShaderMaterial).uniforms;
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

/**
 * The light the stone throws, and the three ways it stops being light.
 *
 * None of this can be seen in a test — there is no GL here — so what is
 * checked is everything *around* the shader that decides whether the effect is
 * light in the air or a second bright object: where it is drawn, what colour
 * it is, and whether it can be turned off.
 */
describe('the light the stone throws', () => {
  const glowUniforms = (gem: GlyphGem): Record<string, { value: unknown }> =>
    (spill(gem).material as ShaderMaterial).uniforms;

  it('is drawn behind the stone, which no sorting would do for it', () => {
    // Both surfaces are transparent and write no depth, so draw order is
    // document order and nothing else. Over the stone this would wash the
    // letter out instead of lighting the air around it.
    const gem = new GlyphGem();

    const order = gem.object3D.children.map((child) => child.name);
    expect(order.indexOf('glyph-gem-glow')).toBeLessThan(order.indexOf('glyph-gem'));
    gem.dispose();
  });

  it('is the stone\'s own colour, whichever stone is cut', () => {
    // A violet letter throwing amber light reads as two objects standing in
    // the same place.
    const gem = new GlyphGem();

    for (let i = 0; i < JEWELS.length; i++) {
      gem.setJewel(i);
      const tint = (glowUniforms(gem)['uTint']!.value as Color).getHex();
      expect(tint).toBe(JEWELS[((i % JEWELS.length) + JEWELS.length) % JEWELS.length]!.edge);
    }
    gem.dispose();
  });

  it('can be turned off completely, for a room it would wash out', () => {
    const gem = new GlyphGem();

    gem.setGlow(0);
    expect(glowUniforms(gem)['uAmount']!.value).toBe(0);
    // And never driven negative, which additive blending would turn into a
    // hole in the camera feed rather than nothing at all.
    gem.setGlow(-3);
    expect(glowUniforms(gem)['uAmount']!.value).toBe(0);
    gem.dispose();
  });

  it('goes dark with the stone rather than hanging in the air after it', () => {
    const gem = new GlyphGem();

    gem.show(0.1);
    gem.update(0.2);
    expect(glowUniforms(gem)['uOpacity']!.value).toBeGreaterThan(0);
    expect(spill(gem).visible).toBe(true);

    gem.hide(0.1);
    gem.update(0.2);
    expect(glowUniforms(gem)['uOpacity']!.value).toBe(0);
    expect(spill(gem).visible).toBe(false);
    gem.dispose();
  });
});

describe('the stone reacting to the child', () => {
  /** The mesh carries the size and the hop; the group stays where it was put. */
  function mesh(gem: GlyphGem): Mesh {
    return stone(gem);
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
    const mesh = stone(gem) as InstancedMesh;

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
    const mesh = stone(gem) as InstancedMesh;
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
    const material = (stone(gem) as InstancedMesh)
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
      turned = Math.max(turned, Math.abs(stone(gem).rotation.y));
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
    expect(stone(gem).rotation.y).toBe(0);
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
  const tilt = (gem: GlyphGem): number => stone(gem).rotation.z;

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

  it('dances to a whistle while it leans to a breath, so neither swallows the other', () => {
    const gem = new GlyphGem();

    gem.dance(1);
    gem.lean(1);
    for (let i = 0; i < 60; i++) gem.update(1 / 60);

    // A whistle dances and a breath tips. Both at once must give both, or one
    // of the two sustained effects is invisible whenever the other is running.
    expect(gem.danceAmount).toBeGreaterThan(0.9);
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


describe('the stone as something the rest of the scene can answer to', () => {
  it('reports how much of itself is there, for the shadow to follow', () => {
    const gem = new GlyphGem();

    expect(gem.solidity).toBe(0);

    gem.show(0.5);
    gem.update(0.25);
    const arriving = gem.solidity;
    expect(arriving).toBeGreaterThan(0);
    expect(arriving).toBeLessThan(1);

    gem.update(1);
    expect(gem.solidity).toBe(1);

    gem.hide(0.5);
    gem.update(1);
    expect(gem.solidity).toBe(0);
    gem.dispose();
  });

  it('works out which way its sides face before it shades them', () => {
    const source = readFileSync(join(process.cwd(), 'src', 'fx', 'GlyphGem.ts'), 'utf8');
    const shader = source.slice(source.indexOf('const GEM_FRAGMENT_SHADER'));

    // Shader arithmetic, so no test can run it — but this much is structural.
    // The gradient of the distance field is the only thing in here that knows
    // which way a stroke's side is turned, and the wall branch returns early.
    // Computed after that branch, as it was, the sides can only be shaded by
    // depth, every side of a stroke comes out the same brightness, and fourteen
    // layers of real extrusion buy parallax and no visible thickness.
    expect(shader.indexOf('float dx =')).toBeLessThan(shader.indexOf('if (vLayer > 0.001)'));
    expect(shader).toMatch(/vec3 wall = [^;]*facing/);
  });

  it('blurs its glow instead of stamping copies of the letter round it', () => {
    // «عليه مثل ٣ ظلال متوهجة لا اريدها». The glow was twelve taps on two
    // circles of six. At radii near a stroke's own width those taps do not
    // merge into light — each is a legible displaced copy of the glyph, and
    // the stone sat inside a rosette of glowing ghosts of itself.
    //
    // No test can run GLSL, so the tap pattern is rebuilt here from the
    // shader's own numbers and measured. What is checked is the property that
    // was violated, not the constants: enough taps, no two on the same circle,
    // and no wide gap of angle for a ghost to stand out in.
    const source = readFileSync(join(process.cwd(), 'src', 'fx', 'GlyphGem.ts'), 'utf8');
    const start = source.indexOf('const GLOW_FRAGMENT_SHADER');
    const shader = source.slice(start, source.indexOf('const GEM_VERTEX_SHADER', start));

    const count = Number(/for \(int i = 0; i < (\d+); i\+\+\)/.exec(shader)?.[1]);
    const step = Number(/float angle = float\(i\) \* ([0-9.]+);/.exec(shader)?.[1]);
    const reach = Number(/float radius = ([0-9.]+) \* sqrt\(k\);/.exec(shader)?.[1]);
    expect(count).toBeGreaterThanOrEqual(12);
    expect(Number.isFinite(step)).toBe(true);
    expect(Number.isFinite(reach)).toBe(true);

    const taps = [...Array(count)].map((_, i) => {
      const k = (i + 0.5) / count;
      return { angle: (i * step) % (Math.PI * 2), radius: reach * Math.sqrt(k) };
    });

    // Every tap at its own distance: a circle of taps all the same distance out
    // is exactly what a rosette is.
    const radii = new Set(taps.map((t) => t.radius.toFixed(4)));
    expect(radii.size).toBe(count);

    // And no empty wedge. A ghost is visible because the taps either side of
    // it are far away in angle; with the gaps even and small there is nowhere
    // for one to stand out.
    const sorted = taps.map((t) => t.angle).sort((a, b) => a - b);
    const gaps = sorted.map((a, i) =>
      i === 0 ? a + Math.PI * 2 - sorted[sorted.length - 1]! : a - sorted[i - 1]!,
    );
    expect(Math.max(...gaps)).toBeLessThan(Math.PI / 4);
  });

  it('throws less light than the stone itself, so the stone is the bright thing', () => {
    // The other half of «اريد ان يظهر كانه جسم واقعي». An object in a room
    // throws a little light; a neon tube is light. At the old weights the air
    // around the letter was bright enough to read as the tube's own glow.
    const source = readFileSync(join(process.cwd(), 'src', 'fx', 'GlyphGem.ts'), 'utf8');
    const start = source.indexOf('const GLOW_FRAGMENT_SHADER');
    const shader = source.slice(start, source.indexOf('const GEM_VERTEX_SHADER', start));

    const weights = /float light = halo \* ([0-9.]+) \+ wash \* ([0-9.]+);/.exec(shader);
    const halo = Number(weights?.[1]);
    const wash = Number(weights?.[2]);

    // Both at their brightest at once — directly under the stroke, where the
    // glow is strongest of all.
    expect(halo + wash).toBeLessThan(0.6);
  });
});

describe('one movement for each sound', () => {
  /** What the letter did over two seconds, as the furthest it went each way. */
  function moved(act: (gem: GlyphGem) => void) {
    const gem = new GlyphGem();
    const body = gem.object3D.getObjectByName('glyph-gem') as InstancedMesh;
    const colour = (body.material as ShaderMaterial).uniforms['uCore']!.value as Color;
    gem.show(0);
    for (let i = 0; i < 5; i++) gem.update(1 / 60);
    const was = { size: body.scale.x, colour: colour.getHex() };
    act(gem);
    const most = { up: 0, aside: 0, turned: 0, tipped: 0, grown: 0, recoloured: false };
    for (let i = 0; i < 120; i++) {
      gem.update(1 / 60);
      most.up = Math.max(most.up, body.position.y);
      most.aside = Math.max(most.aside, Math.abs(body.position.x));
      most.turned = Math.max(most.turned, body.rotation.y);
      most.tipped = Math.max(most.tipped, Math.abs(body.rotation.z));
      most.grown = Math.max(most.grown, body.scale.y / was.size);
      most.recoloured ||= colour.getHex() !== was.colour;
    }
    gem.dispose();
    return most;
  }

  it('never answers two of them the same way', () => {
    // «التصفير والتصفيق والفرقعة تقريبا يفعلان نفس الشي»: the clap hopped and the
    // whistle lifted, which to a child is up and up.
    const clap = moved((gem) => gem.jump());
    const tongue = moved((gem) => gem.twirl());
    const whistle = moved((gem) => gem.dance(1));
    const breath = moved((gem) => gem.lean(1));
    const shout = moved((gem) => gem.setExcitement(1));

    expect(clap.up).toBeGreaterThan(0.08);
    for (const other of [tongue, whistle, breath, shout]) expect(other.up).toBeLessThan(0.02);

    expect(tongue.turned).toBeGreaterThan(Math.PI * 3);
    for (const other of [clap, whistle, breath, shout]) expect(other.turned).toBe(0);

    expect(whistle.aside).toBeGreaterThan(0.03);
    expect(whistle.recoloured).toBe(true);
    for (const other of [clap, tongue, breath, shout]) {
      expect(other.aside).toBeLessThan(0.005);
      expect(other.recoloured).toBe(false);
    }

    expect(breath.tipped).toBeGreaterThan(0.25);
    expect(shout.grown).toBeGreaterThan(1.5);
  });

  it('gives the letter its own colour back when the tune ends', () => {
    const gem = new GlyphGem();
    gem.setJewel(2);
    const body = gem.object3D.getObjectByName('glyph-gem') as InstancedMesh;
    const colour = (body.material as ShaderMaterial).uniforms['uCore']!.value as Color;
    const own = colour.getHex();
    gem.dance(1);
    for (let i = 0; i < 60; i++) gem.update(1 / 60);
    gem.dance(0);
    for (let i = 0; i < 180; i++) gem.update(1 / 60);
    expect(colour.getHex()).toBe(own);
    gem.dispose();
  });

  it('opens out as it arrives, and ends at its own size', () => {
    const gem = new GlyphGem();
    const body = gem.object3D.getObjectByName('glyph-gem') as InstancedMesh;
    gem.update(1 / 60);
    const whole = body.scale.x;
    gem.show(1);
    gem.update(1 / 60);
    expect(body.scale.x).toBeLessThan(whole * 0.7);
    for (let i = 0; i < 70; i++) gem.update(1 / 60);
    expect(body.scale.x).toBeCloseTo(whole, 5);
    gem.dispose();
  });
});
