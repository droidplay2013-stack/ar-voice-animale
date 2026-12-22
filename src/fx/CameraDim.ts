import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from 'three';

/**
 * A dark pane over the camera picture, and under everything the game draws.
 *
 * **Why it is in the scene and not a DOM layer.** In AR the camera feed is
 * composited by the system *behind* a transparent canvas, so there is no DOM
 * layer between the two: an overlay dark enough to calm a bright room would
 * also dim the letter and the dust, which is exactly backwards. Drawn first
 * inside the scene instead, it darkens only what is already there — the room —
 * and every lit thing afterwards paints over it at full strength.
 *
 * That inversion is the whole feature: «اعتمها قليلا لتظهر الغبار السحري
 * بوضوح». The dust does not get brighter, the room gets darker, and the dust
 * wins by contrast.
 *
 * **Why clip space.** The quad must cover the view whatever the camera is
 * doing, and in AR the camera is a head that moves every frame. Writing
 * `gl_Position` straight from the vertex positions skips the view and
 * projection matrices entirely, so it is nailed to the viewport and nothing can
 * put it out of frame.
 */
const VERTEX = `
void main() {
  // Already in clip space. No view, no projection, no camera to follow.
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAGMENT = `
uniform float uDim;

void main() {
  // Black at uDim alpha: ordinary alpha blending then darkens whatever the
  // camera put behind it, without tinting it.
  gl_FragColor = vec4(0.0, 0.0, 0.0, uDim);
}
`;

/** Drawn before anything else in the scene. */
const FIRST = -10000;

export class CameraDim {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor(dim = 0) {
    const geometry = new BufferGeometry();
    // Two triangles covering clip space exactly.
    geometry.setAttribute(
      'position',
      new BufferAttribute(
        new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]),
        3,
      ),
    );

    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uDim: { value: dim } },
      transparent: true,
      // It is a backdrop, not an object in the room: it must neither be hidden
      // by geometry nor hide any.
      depthTest: false,
      depthWrite: false,
    });

    this.mesh = new Mesh(geometry, this.material);
    this.mesh.renderOrder = FIRST;
    // A clip-space quad has no position in the world, so the usual test for
    // whether it is in view would throw it away on most frames.
    this.mesh.frustumCulled = false;
    this.mesh.visible = dim > 0;
  }

  /** How dark the room goes, 0 (untouched) to 1 (black). */
  set dim(value: number) {
    const clamped = Math.min(1, Math.max(0, value));
    this.material.uniforms.uDim!.value = clamped;
    // Hidden rather than drawn at zero: a transparent full-screen pass costs
    // fill rate on a phone for no visible result.
    this.mesh.visible = clamped > 0;
  }

  get dim(): number {
    return this.material.uniforms.uDim!.value as number;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
