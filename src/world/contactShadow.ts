import { BufferAttribute, CircleGeometry, Mesh, MeshBasicMaterial } from 'three';

/** Lifted off the floor so it never fights the floor plane for depth. */
const LIFT = 0.002;

export interface ContactShadowOptions {
  /** Radius in metres. Should roughly match the animal's footprint. */
  readonly radius?: number;
  readonly opacity?: number;
}

/**
 * A soft dark disc for an animal to stand on.
 *
 * Without one the animal reads as *floating over* the ground rather than
 * standing on it — contact shadow is the single cheapest cue that sells a
 * placement, in AR and in the preview alike.
 *
 * The falloff is baked into vertex alpha instead of a texture, so it costs one
 * draw call, no image decode and no canvas (which the test environment has none
 * of). `CircleGeometry` is a triangle fan: vertex 0 is the centre, the rest are
 * the rim, which is exactly the gradient wanted.
 */
export function createContactShadow(options: ContactShadowOptions = {}): Mesh {
  const radius = options.radius ?? 0.42;
  const opacity = options.opacity ?? 0.34;

  const geometry = new CircleGeometry(radius, 32);
  const vertexCount = geometry.getAttribute('position').count;
  const colors = new Float32Array(vertexCount * 4);
  for (let i = 0; i < vertexCount; i++) {
    colors[i * 4 + 3] = i === 0 ? opacity : 0;
  }
  geometry.setAttribute('color', new BufferAttribute(colors, 4));

  const shadow = new Mesh(
    geometry,
    new MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      vertexColors: true,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = LIFT;
  shadow.renderOrder = -1;
  return shadow;
}


/**
 * How far a shadow slides per metre of height, at a light 45° off vertical.
 *
 * The cap matters more than the slope. A light low on the horizon casts a
 * shadow halfway across the room, which is true and useless: it leaves the
 * scene with a dark smear beside it and nothing underneath, and the eye reads
 * *that* as the object floating. Real rooms are lit from above anyway.
 */
const MAX_SLIDE = 0.6;

/**
 * Moves a contact shadow to where the room's light would actually cast it.
 *
 * A shadow directly beneath an object is the one arrangement a real light
 * almost never produces, and it is what the eye uses to decide a thing has
 * been pasted on. Offsetting it by the light's own direction costs two
 * multiplications and is the strongest remaining cue after the shadow itself.
 *
 * `direction` points **towards** the light, as the spec reports it, so the
 * shadow goes the other way.
 */
export function castShadowFrom(
  shadow: Mesh,
  direction: { x: number; y: number; z: number },
  height: number,
): void {
  // Straight overhead, or no estimate at all: directly underneath is correct.
  const up = Math.max(Math.abs(direction.y), 0.2);
  const slide = Math.min(height / up, MAX_SLIDE);
  shadow.position.x = -direction.x * slide;
  shadow.position.z = -direction.z * slide;
}
