import type { CommandOutcome, CommandRequest } from './Command';

/**
 * The single component allowed to act on a command.
 *
 * Nothing else in the codebase may drive an animal: speech, AI, missions and UI
 * all produce `CommandRequest`s and hand them here. Implemented in phase 9.
 */
export interface CommandExecutor {
  execute(request: CommandRequest): Promise<readonly CommandOutcome[]>;
  /** Cancels whatever is currently running (the STOP command, or leaving AR). */
  cancelAll(): void;
}
