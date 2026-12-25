import type { CommandAction } from '@/commands/Command';

/**
 * A mission is data, not code: which orders the child has to give, in turn.
 * `MissionEngine` ticks them off as the animal carries them out, so adding a
 * mission never means writing game logic.
 */
export interface MissionStep {
  /** What the genie says and the screen shows, e.g. «قل له: اقفز». */
  readonly instruction: string;
  readonly requiredAction: CommandAction;
}

export interface Mission {
  readonly id: string;
  readonly title: string;
  readonly steps: readonly MissionStep[];
  /** Stars awarded on completion (1-3). */
  readonly reward: number;
}
