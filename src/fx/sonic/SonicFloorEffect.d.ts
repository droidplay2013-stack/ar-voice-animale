import type { Object3D } from 'three';

/**
 * Types for the ported Sonic Floor.
 *
 * The effect itself stays JavaScript on purpose. It is nine hundred lines of
 * hand-tuned GLSL and exposure maths carried over intact from an earlier
 * project of this author's; retyping it by hand would risk every one of those
 * tunings for no gain, and the shaders are strings either way. This file is the
 * seam that lets the rest of the project keep its strictness around it.
 *
 * Only what `SonicFloor` actually calls is declared. Anything else the effect
 * can do is invisible from here until someone needs it and writes it down.
 */

/** What the effect reads from the music each frame. */
export interface SonicAudio {
  bass: number;
  mid: number;
  high: number;
  energy: number;
  beat: number;
  bassPeak: number;
  bassRaw: number;
  frequency: Uint8Array;
  peakHz: number;
}

export declare class SonicFloorEffect {
  constructor();
  /** The group to add to a scene. */
  getObject(): Object3D | null;
  /** `time` is accumulated seconds; the effect derives its own delta from it. */
  update(time: number, audio: SonicAudio | undefined): void;
  setScale(value: number): void;
  setSpeed(value: number): void;
  setIntensity(value: number): void;
  setGlow(on: boolean): void;
  /** Room light from WebXR: 1 is an ordinary room. */
  setEnvLight(intensity: number, r?: number, g?: number, b?: number): void;
}
