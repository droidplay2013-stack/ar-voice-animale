import type { Object3D } from 'three';

/**
 * The animal braced against a child's breath.
 *
 * «النفخ يجعله يتاثر مثل المساعد كان عاصفه عليه» — the same gale the genie
 * already leans into, on four legs. A dog cannot be blown sideways the way a
 * floating genie can, so what a blow buys here is a *brace*: the weight goes
 * back, the body dips away from the wind, and the whole animal is shoved about
 * by the gusts inside the stream rather than held at a tidy angle.
 *
 * **Written on the root, and only two of its three angles.** The mixer
 * overwrites every bone each frame, so anything layered on bones has to be
 * written after it; the root is not animated at all, which makes it the one
 * transform that can be leaned on without racing the clips. Its `y` is left
 * strictly alone: that is the direction the dog is facing, and travel writes
 * it. Pitch and roll are nobody else's.
 */

/** How far back it leans in a full gale, in radians — about fourteen degrees. */
const LEAN = 0.25;
/** How hard the gusts shove it, on top of the lean. */
const BUFFET = 0.09;
/** And how much of that shove arrives as a roll rather than a pitch. */
const ROLL = 0.11;
/** Gusts a second. Fast enough to read as wind, slow enough not to blur. */
const BUFFET_SPEED = 14;
/** How quickly it braces, and how slowly it lets go. */
const BRACE = 9;
const RELAX = 3.4;

export class WindBuffet {
  private wind = 0;
  private shown = 0;
  private time = 0;
  private readonly basePitch: number;
  private readonly baseRoll: number;

  constructor(private readonly root: Object3D) {
    // Captured rather than assumed to be zero: the model may be mounted at an
    // angle, and a brace is an offset from wherever it stands, not a pose.
    this.basePitch = root.rotation.x;
    this.baseRoll = root.rotation.z;
  }

  /** This frame's blow, 0..1. Call before `update()`. */
  setWind(strength: number): void {
    this.wind = Math.min(Math.max(strength, 0), 1);
  }

  /** How far into the brace it is now, 0..1. For tests and debugging. */
  get bracing(): number {
    return this.shown;
  }

  update(delta: number): void {
    if (delta <= 0) return;
    // Fast in, slow out, so a breath that wavers does not make the dog flicker
    // and one that stops lets it straighten up instead of snapping back.
    const rate = this.wind > this.shown ? BRACE : RELAX;
    this.shown += (this.wind - this.shown) * (1 - Math.exp(-rate * delta));
    this.time += delta;

    // Two waves that do not share a period, so the gusting never finds a beat
    // a child can predict. One alone reads as a machine.
    const gust =
      Math.sin(this.time * BUFFET_SPEED) * 0.7 +
      Math.sin(this.time * BUFFET_SPEED * 0.41 + 1.7) * 0.3;

    this.root.rotation.x = this.basePitch + this.shown * (LEAN + gust * BUFFET);
    this.root.rotation.z = this.baseRoll + this.shown * gust * ROLL;
  }

  /** Stands it straight again. For when the mode ends mid-gust. */
  release(): void {
    this.wind = 0;
    this.shown = 0;
    this.root.rotation.x = this.basePitch;
    this.root.rotation.z = this.baseRoll;
  }
}
