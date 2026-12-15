import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Points,
  ShaderMaterial,
} from 'three';
import type { Disposable } from '@/core/Disposable';

/**
 * Fraction of the transition spent staggering particles.
 *
 * Shared with the vertex shader through a uniform: the CPU needs the same
 * formula to know where a particle *currently* is when a morph is interrupted,
 * and two copies of the number would drift apart.
 */
const STAGGER = 0.35;

export interface ParticleFieldOptions {
  readonly count?: number;
  /** Point size in pixels at one metre from the camera. */
  readonly size?: number;
  /**
   * Colours the grains are drawn from, one picked per particle at construction.
   * Give it several and the cloud is genuinely multi-coloured; give it two and
   * it is the warm ramp it used to be.
   */
  readonly palette?: readonly number[];
  readonly colorA?: number;
  readonly colorB?: number;
  /** How far particles bow outward mid-flight, in metres. */
  readonly swirl?: number;
  /**
   * Fraction of grains that throw a four-point star when they flash, 0..1.
   * A few is magic; many is a christmas tree.
   */
  readonly glintShare?: number;
}

/**
 * A cloud of glowing points that can take any shape and morph between shapes.
 *
 * **All motion lives in the vertex shader.** Every particle carries where it is
 * coming from, where it is going and a random seed; the CPU updates a single
 * `uProgress` uniform per frame. Moving five thousand positions in JavaScript
 * every frame would cost more than the rest of the game put together on a
 * mid-range phone — this costs one number.
 */
export class ParticleField implements Disposable {
  readonly object3D: Points;
  readonly count: number;

  private readonly geometry: BufferGeometry;
  private readonly material: ShaderMaterial;
  private readonly from: Float32Array;
  private readonly to: Float32Array;

  private readonly baseSize: number;
  private progress = 1;
  private duration = 1;
  private opacity = 0;
  private targetOpacity = 0;
  private fadeSpeed = 2;

  constructor(options: ParticleFieldOptions = {}) {
    this.count = options.count ?? 5000;
    this.from = new Float32Array(this.count * 3);
    this.to = new Float32Array(this.count * 3);

    const seeds = new Float32Array(this.count);
    const sizes = new Float32Array(this.count);
    const colors = new Float32Array(this.count * 3);
    const glints = new Float32Array(this.count);

    // Colour is decided once, on the CPU, and carried by the particle. The
    // alternative — indexing a palette inside the shader — buys nothing and
    // costs a uniform array plus dynamic indexing on every fragment.
    const palette = (options.palette ?? [options.colorA ?? 0xffe6a8, options.colorB ?? 0xff9a2e]).map(
      (hex) => new Color(hex),
    );
    this.baseSize = options.size ?? 16;
    const glintShare = options.glintShare ?? 0.16;
    const swatch = new Color();

    for (let i = 0; i < this.count; i++) {
      seeds[i] = Math.random();
      // Varied grain sizes read as dust; identical dots read as a texture.
      sizes[i] = 0.55 + Math.random() * Math.random() * 1.1;

      swatch.copy(palette[Math.floor(Math.random() * palette.length)] as Color);
      // Without this the cloud separates into as many flat groups as there are
      // colours; the spread keeps it reading as one material.
      const tint = 0.78 + Math.random() * 0.42;
      colors[i * 3] = swatch.r * tint;
      colors[i * 3 + 1] = swatch.g * tint;
      colors[i * 3 + 2] = swatch.b * tint;

      glints[i] = Math.random() < glintShare ? 0.55 + Math.random() * 0.45 : 0;
    }

    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(this.from, 3));
    this.geometry.setAttribute('aTo', new BufferAttribute(this.to, 3));
    this.geometry.setAttribute('aSeed', new BufferAttribute(seeds, 1));
    this.geometry.setAttribute('aSize', new BufferAttribute(sizes, 1));
    this.geometry.setAttribute('aColor', new BufferAttribute(colors, 3));
    this.geometry.setAttribute('aGlint', new BufferAttribute(glints, 1));

    this.material = new ShaderMaterial({
      uniforms: {
        uProgress: { value: 1 },
        uTime: { value: 0 },
        uSize: { value: this.baseSize },
        uPixelRatio: { value: 1 },
        uSwirl: { value: options.swirl ?? 0.14 },
        uStagger: { value: STAGGER },
        uWave: { value: 0 },
        uWaveScale: { value: 26 },
        uWaveSpeed: { value: 1.3 },
        uDrift: { value: 0.004 },
        uDriftSpeed: { value: 1.4 },
        uOpacity: { value: 0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      // Additive blending is what makes overlapping dust glow instead of
      // flattening into a grey smear.
      blending: AdditiveBlending,
    });

    this.object3D = new Points(this.geometry, this.material);
    // Positions are computed in the shader, so the CPU-side bounding sphere is
    // meaningless and would cull the cloud at the wrong moment.
    this.object3D.frustumCulled = false;
  }

  get isMorphing(): boolean {
    return this.progress < 1;
  }

  get visibleOpacity(): number {
    return this.opacity;
  }

  /** Places every particle immediately, with no transition. */
  setShape(targets: Float32Array): void {
    this.from.set(targets);
    this.to.set(targets);
    this.progress = 1;
    this.markDirty();
  }

  /** Flies the cloud from wherever it is now into a new shape. */
  morphTo(targets: Float32Array, duration = 1.4): void {
    this.captureCurrentInto(this.from);
    this.to.set(targets);
    this.progress = 0;
    this.duration = Math.max(duration, 0.01);
    this.markDirty();
  }

  /** `seconds` is how long this transition takes, whatever distance it covers. */
  fadeTo(opacity: number, seconds = 0.5): void {
    this.targetOpacity = opacity;
    this.fadeSpeed = Math.abs(opacity - this.opacity) / Math.max(seconds, 0.01);
  }

  /**
   * Ripples the settled shape, like cloth catching a draught.
   *
   * A shape held perfectly still reads as a printed stencil; a slow crossing
   * wave makes the same points read as woven, suspended dust. Set the amplitude
   * to 0 for shapes that must stay exact, such as an animal's silhouette.
   */
  /**
   * How far each grain wanders on its own, and how slowly.
   *
   * This is what makes a settled shape read as *floating dust* rather than a
   * fixed constellation: every particle drifts on its own three-axis path, so
   * the cloud is never still and never moves as one body. Keep it near zero for
   * shapes that must stay exact.
   */
  setDrift(amplitude: number, speed = 1): void {
    this.material.uniforms['uDrift']!.value = amplitude;
    this.material.uniforms['uDriftSpeed']!.value = speed;
  }

  setWave(amplitude: number, scale = 26, speed = 1.3): void {
    const uniforms = this.material.uniforms;
    uniforms['uWave']!.value = amplitude;
    uniforms['uWaveScale']!.value = scale;
    uniforms['uWaveSpeed']!.value = speed;
  }

  /** Called by the renderer owner so point size stays constant across devices. */
  /**
   * Scales the grain size around whatever the field was built with.
   *
   * Grain size is the single number that decides whether a cloud reads as dust
   * or as molten metal, and the right value is a judgement about how it looks —
   * which means it has to be adjustable while looking at it.
   */
  setSizeScale(scale: number): void {
    this.material.uniforms['uSize']!.value = this.baseSize * scale;
  }

  setPixelRatio(ratio: number): void {
    this.material.uniforms['uPixelRatio']!.value = ratio;
  }

  update(delta: number): void {
    const uniforms = this.material.uniforms;
    uniforms['uTime']!.value += delta;

    if (this.progress < 1) {
      this.progress = Math.min(1, this.progress + delta / this.duration);
      uniforms['uProgress']!.value = this.progress;
    }

    if (this.opacity !== this.targetOpacity) {
      const step = this.fadeSpeed * delta;
      const difference = this.targetOpacity - this.opacity;
      this.opacity =
        Math.abs(difference) <= step ? this.targetOpacity : this.opacity + Math.sign(difference) * step;
      uniforms['uOpacity']!.value = this.opacity;
      this.object3D.visible = this.opacity > 0.001;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.object3D.removeFromParent();
  }

  /**
   * Writes each particle's current position into `out`, mirroring the shader's
   * staggered easing. Without this, interrupting a morph would snap the cloud
   * back to where the previous transition started.
   */
  private captureCurrentInto(out: Float32Array): void {
    const seeds = this.geometry.getAttribute('aSeed') as BufferAttribute;
    for (let i = 0; i < this.count; i++) {
      const eased = smoothstep(particleProgress(this.progress, seeds.getX(i)));
      for (let axis = 0; axis < 3; axis++) {
        const index = i * 3 + axis;
        const start = this.from[index] as number;
        const end = this.to[index] as number;
        out[index] = start + (end - start) * eased;
      }
    }
  }

  private markDirty(): void {
    this.material.uniforms['uProgress']!.value = this.progress;
    (this.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('aTo') as BufferAttribute).needsUpdate = true;
  }
}

/** Per-particle progress: later seeds start later, so the cloud arrives as a wave. */
export function particleProgress(progress: number, seed: number): number {
  const delay = seed * STAGGER;
  return clamp01((progress - delay) / (1 - STAGGER));
}

export function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uProgress;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uSwirl;
  uniform float uStagger;
  uniform float uWave;
  uniform float uWaveScale;
  uniform float uWaveSpeed;
  uniform float uDrift;
  uniform float uDriftSpeed;

  attribute vec3 aTo;
  attribute float aSeed;
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aGlint;

  varying vec3 vColor;
  varying float vTwinkle;
  varying float vGlint;

  void main() {
    // Staggered start: the cloud arrives as a wave, not a wall.
    float t = clamp((uProgress - aSeed * uStagger) / (1.0 - uStagger), 0.0, 1.0);
    float eased = t * t * (3.0 - 2.0 * t);

    vec3 pos = mix(position, aTo, eased);

    // Bow the path outward at mid-flight so dust curves instead of sliding.
    // Named apart from the per-grain drift below: two different ideas, and
    // GLSL rejects the whole shader if they share one name.
    vec3 bow = normalize(vec3(
      aSeed - 0.5,
      fract(aSeed * 7.3) - 0.5,
      fract(aSeed * 13.7) - 0.5
    ) + 0.0001);
    pos += bow * sin(eased * 3.14159) * uSwirl;

    // Every grain wanders on its own slow path. Three different frequencies per
    // axis, offset by the seed, so no two drift alike and the cloud never moves
    // as one body — which is what floating dust looks like.
    float drift = uDrift * (1.0 + (1.0 - eased));
    float driftTime = uTime * uDriftSpeed;
    pos.x += sin(driftTime * 0.71 + aSeed * 31.0) * drift;
    pos.y += cos(driftTime * 0.53 + aSeed * 27.0) * drift * 1.15;
    pos.z += sin(driftTime * 0.61 + aSeed * 19.0) * drift;

    // Two crossing waves ripple the settled shape like a hanging cloth. Scaled
    // by the arrival easing, so the flight stays clean and only the result
    // breathes once it lands.
    float ripple = 0.0;
    if (uWave > 0.0) {
      ripple = sin(pos.x * uWaveScale + uTime * uWaveSpeed)
             * cos(pos.y * uWaveScale * 0.68 - uTime * uWaveSpeed * 0.7);
      pos.z += ripple * uWave * eased;
      pos.y += ripple * uWave * 0.28 * eased;
    }

    // Two rhythms, because one is not enough to read as sparkle: a shallow
    // shimmer everyone shares keeps the cloud alive, and a rare sharp flash
    // per grain is the thing a child actually sees twinkling. The high power
    // is what makes the flash a spike rather than a slow pulse.
    float shimmer = 0.72 + 0.28 * sin(uTime * 2.1 + aSeed * 42.0);
    float flash = pow(0.5 + 0.5 * sin(uTime * 1.4 + aSeed * 91.0), 20.0);

    vec4 viewPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * viewPosition;
    // Flashing grains swell, so the star has room to be seen at all.
    // A star drawn inside a five-pixel quad is not a star. Flashing grains
    // swell enough for the flare to have somewhere to go.
    float glint = aGlint * flash;
    gl_PointSize = uSize * aSize * uPixelRatio * (1.0 + glint * 2.8)
                 / max(-viewPosition.z, 0.001);

    vColor = aColor;
    vGlint = glint;
    // Crests of the ripple brighten, which is what makes the weave visible.
    vTwinkle = shimmer + flash * 1.6 + (1.0 - eased) * 0.2 + ripple * 0.22 * eased;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying vec3 vColor;
  varying float vTwinkle;
  varying float vGlint;

  /** Where the grains are lit from. Constant, so the whole cloud agrees. */
  const vec3 LIGHT = vec3(-0.42, 0.62, 0.66);

  void main() {
    vec2 offset = gl_PointCoord * 2.0 - 1.0;
    float radiusSq = dot(offset, offset);

    // Gaussian falloff, not a hard-edged disc: this is the difference between
    // grains of light and confetti. No cutoff, so nothing shows a rim.
    float body = exp(-radiusSq * 3.6);

    // A point is flat; a sphere normal recovered from the point's own
    // coordinates is not. Lighting that normal gives every grain a lit side
    // and a highlight, which is what makes a bead read as a bead in a scene
    // the child can walk around.
    float dome = sqrt(max(0.0, 1.0 - radiusSq));
    vec3 normal = vec3(offset, dome);
    float facing = max(dot(normal, normalize(LIGHT)), 0.0);
    float shading = 0.45 + 0.55 * facing;
    float highlight = pow(facing, 26.0);

    // The four-point star, only on grains chosen to glint and only while they
    // flash. A cross flare is the shape children read as a sparkle; a brighter
    // dot is just a brighter dot.
    vec2 axis = abs(offset);
    float horizontal = exp(-axis.y * axis.y * 210.0) * exp(-axis.x * axis.x * 1.2);
    float vertical = exp(-axis.x * axis.x * 210.0) * exp(-axis.y * axis.y * 1.2);
    float star = (horizontal + vertical) * vGlint;

    float alpha = body + star * 0.8;
    if (alpha < 0.004) discard;

    // Kept deliberately colour-heavy: these grains are additively blended and
    // a letter packs thousands of them into a thin stroke, so every white term
    // stacks and bleaches the hue out of the shape. The white is a small
    // highlight on each bead, not the body of it.
    vec3 color = vColor * shading * vTwinkle;
    color += vec3(1.0) * highlight * 0.35;
    color += (vColor * 1.7 + vec3(0.22)) * star;

    gl_FragColor = vec4(color, min(alpha, 1.0) * uOpacity);
  }
`;
