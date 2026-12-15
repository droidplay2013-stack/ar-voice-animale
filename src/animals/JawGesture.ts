import type { Object3D } from 'three';
import { MathUtils } from 'three';
import type { Logger } from '@/core/Logger';
import { findBone, listBonesMatching } from './BoneLookup';

export type JawAxis = 'x' | 'y' | 'z';

export interface JawSettings {
  /** Bone name inside the model, e.g. `jaw_jnt.41_39`. */
  readonly bone: string;
  /** How far the mouth opens at full loudness. */
  readonly angleDegrees?: number;
  /**
   * Hard cap on the bone's final angle, in degrees.
   *
   * A rig is only skinned for the range its animator used; beyond that the mesh
   * around the hinge tears open and the unlit inside of the head shows through
   * as a dark patch. Read the real range off the model's own animation and put
   * it here — for the current dog the artist never exceeds 15°.
   */
  readonly limitDegrees?: number;
  /** Which local axis opens the jaw — depends on how the rig was built. */
  readonly axis?: JawAxis;
  /** Seconds for one open-and-close, used only when no sound drives the jaw. */
  readonly durationSeconds?: number;
  /** Multiplier from sound loudness (RMS) to mouth opening. */
  readonly sensitivity?: number;
  /** How fast the mouth closes again, 0..1 per frame. Opening is instant. */
  readonly release?: number;
}

const DEFAULT_ANGLE = 12;
const DEFAULT_LIMIT = 15;
const DEFAULT_DURATION = 0.18;
const DEFAULT_SENSITIVITY = 4;
const DEFAULT_RELEASE = 0.25;
/** Fraction of the fallback envelope spent opening; the rest closes. */
const ATTACK_FRACTION = 0.25;

/**
 * Opens the dog's mouth when it barks.
 *
 * The model has no bark animation, but it does have a rigged jaw, so the
 * movement is generated. It runs in one of two modes:
 *
 *  - **Driven by the sound** (preferred). `drive()` receives the live loudness
 *    of the bark that is playing, so the mouth follows the actual waveform. A
 *    fixed curve can only ever *approximate* the timing of a recording — the
 *    attack of a real bark is far sharper than any symmetric envelope — which is
 *    why hand-tuned durations always looked slightly out of sync.
 *  - **Timed fallback**, when audio is unavailable or muted: a fast open and a
 *    slower close, so a silent dog still moves its mouth.
 *
 * **Must be updated after the animation mixer.** The mixer rewrites every bone
 * from the clip each frame; this layers on top, which also means the rotation
 * cannot accumulate.
 */
export class JawGesture {
  private readonly bone: Object3D | undefined;
  private readonly angle: number;
  private readonly limit: number;
  private readonly axis: JawAxis;
  private readonly duration: number;
  private readonly sensitivity: number;
  private readonly release: number;

  /** Loudness reported for this frame, if any. */
  private drivenLevel: number | undefined;
  /** Smoothed opening, 0..1. */
  private openness = 0;
  /** Remaining fallback cycles, including the one in progress. */
  private remaining = 0;
  private elapsed = 0;

  constructor(root: Object3D, settings: JawSettings, logger: Logger) {
    this.angle = MathUtils.degToRad(settings.angleDegrees ?? DEFAULT_ANGLE);
    this.limit = MathUtils.degToRad(settings.limitDegrees ?? DEFAULT_LIMIT);
    this.axis = settings.axis ?? 'x';
    this.duration = settings.durationSeconds ?? DEFAULT_DURATION;
    this.sensitivity = settings.sensitivity ?? DEFAULT_SENSITIVITY;
    this.release = settings.release ?? DEFAULT_RELEASE;

    this.bone = findBone(root, settings.bone);
    if (!this.bone) {
      // Naming the candidates turns a silent failure into a one-line config fix.
      logger
        .child('JawGesture')
        .warn(`jaw bone "${settings.bone}" not found; barking stays silent-mouthed`, {
          candidates: listBonesMatching(root, 'jaw'),
        });
    }
  }

  get isAvailable(): boolean {
    return this.bone !== undefined;
  }

  get isActive(): boolean {
    return this.remaining > 0 || this.openness > 0.01 || this.drivenLevel !== undefined;
  }

  /** Current opening, 0..1. Exposed for tests and debugging. */
  get currentOpenness(): number {
    return this.openness;
  }

  /** Feeds this frame's sound loudness. Call before `update()`. */
  drive(level: number): void {
    this.drivenLevel = level;
  }

  /** Queues `count` open-and-close cycles for when no sound is available. */
  trigger(count = 1): void {
    if (!this.bone) return;
    if (this.remaining === 0) this.elapsed = 0;
    this.remaining += count;
  }

  update(delta: number): void {
    const bone = this.bone;
    if (!bone) return;

    const level = this.drivenLevel;
    this.drivenLevel = undefined;

    if (level !== undefined) {
      // Instant attack, smoothed release: a mouth snaps open and eases shut.
      const target = Math.min(level * this.sensitivity, 1);
      this.openness =
        target > this.openness ? target : this.openness + (target - this.openness) * this.release;
      // Any queued fallback is irrelevant while real audio is driving.
      this.remaining = 0;
    } else if (this.remaining > 0) {
      this.elapsed += delta;
      if (this.elapsed >= this.duration) {
        this.elapsed -= this.duration;
        this.remaining -= 1;
      }
      this.openness = this.remaining > 0 ? envelope(this.elapsed / this.duration) : 0;
    } else if (this.openness > 0) {
      this.openness += (0 - this.openness) * this.release;
      if (this.openness < 0.01) this.openness = 0;
    }

    if (this.openness > 0) {
      // The clip may already hold the jaw partly open; adding to that unchecked
      // is what tears the mesh. Cap what *this* gesture adds — but never pull
      // the bone below where the animation put it, even past the cap.
      const base = bone.rotation[this.axis];
      const opened = base + this.angle * this.openness;
      bone.rotation[this.axis] = Math.max(base, Math.min(opened, this.limit));
    }
  }
}

/** Fast open, slower close — the shape of a bark, unlike a symmetric sine. */
function envelope(progress: number): number {
  if (progress <= ATTACK_FRACTION) return progress / ATTACK_FRACTION;
  const closing = (progress - ATTACK_FRACTION) / (1 - ATTACK_FRACTION);
  return Math.max(0, 1 - closing ** 1.5);
}
