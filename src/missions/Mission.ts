import type { CommandAction } from '@/commands/Command';

/**
 * A mission is data, not code: it declares which commands the child has to
 * perform. `MissionEngine` (phase 10) watches `command:completed` events and
 * ticks steps off, so adding a mission never means writing game logic.
 */
export interface MissionStep {
  /** Arabic instruction shown to the child, e.g. "اطلب من الكلب أن يجلس". */
  readonly instruction: string;
  readonly requiredAction: CommandAction;
  readonly requiredTarget?: string;
  /** How many times the action must succeed. Defaults to 1. */
  readonly repetitions?: number;
}

export interface Mission {
  readonly id: string;
  readonly title: string;
  readonly animalId: string;
  readonly steps: readonly MissionStep[];
  /** Stars awarded on completion (1-3). */
  readonly reward: number;
}

export enum MissionStatus {
  Locked = 'locked',
  Available = 'available',
  Active = 'active',
  Completed = 'completed',
}

export interface MissionProgress {
  readonly missionId: string;
  readonly status: MissionStatus;
  readonly completedSteps: number;
  readonly earnedStars: number;
}
