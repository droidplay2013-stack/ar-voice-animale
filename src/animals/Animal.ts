import type { Object3D } from 'three';
import type { Disposable } from '@/core/Disposable';

/**
 * Logical animation slots. Game code only ever refers to these; the mapping to
 * the actual clip names inside a GLB lives in `config/animals.ts`, so swapping a
 * model never touches game logic.
 */
export enum AnimalClip {
  Idle = 'idle',
  Walk = 'walk',
  Run = 'run',
  LieDown = 'lie-down',
  Stand = 'stand',
  Jump = 'jump',
  Bark = 'bark',
  Dance = 'dance',
  Eat = 'eat',
  /** Tricks — not every animal has them; unmapped clips are simply unsupported. */
  RollOver = 'roll-over',
  ShakePaw = 'shake-paw',
}

/**
 * Which clips are continuous states and which are one-shot actions.
 * A one-shot clip holds its final pose when it ends — a dog told to sit stays
 * sitting instead of snapping back upright.
 */
const LOOPING_CLIPS: ReadonlySet<AnimalClip> = new Set([
  AnimalClip.Idle,
  AnimalClip.Walk,
  AnimalClip.Run,
  AnimalClip.Stand,
  AnimalClip.Dance,
]);

export function isLoopingClip(clip: AnimalClip): boolean {
  return LOOPING_CLIPS.has(clip);
}

/** Logical sound slots, resolved to files through `config/animals.ts`. */
export enum AnimalSound {
  Bark = 'bark',
  Happy = 'happy',
  Eat = 'eat',
}

/**
 * Contract every animal fulfils. `Dog` (phase 4-6) is the first implementation;
 * `Cat`, `Lion`, `Rabbit` later implement the same interface, and no other
 * subsystem needs to change to support them.
 */
export interface Animal extends Disposable {
  readonly id: string;
  /** The node placed into the AR scene graph. Owned by the animal. */
  readonly object3D: Object3D;

  /** Advance animation and locomotion. Called once per frame by the game loop. */
  update(deltaSeconds: number): void;

  playClip(clip: AnimalClip, options?: { loop?: boolean }): Promise<void>;
  playSound(sound: AnimalSound): void;

  /** Cancels any in-flight movement/animation and returns to idle. */
  stop(): void;

  supports(clip: AnimalClip): boolean;
}
