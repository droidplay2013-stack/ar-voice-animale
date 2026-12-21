/**
 * The vocabulary of the game. Everything the player can make an animal do is
 * expressed as one of these actions — spoken Arabic, a UI button and the AI
 * parser all converge here before anything touches the 3D scene.
 */
export enum CommandAction {
  Come = 'COME',
  Sit = 'SIT',
  LieDown = 'LIE_DOWN',
  Stand = 'STAND',
  Stop = 'STOP',
  Walk = 'WALK',
  Run = 'RUN',
  Jump = 'JUMP',
  Bark = 'BARK',
  Follow = 'FOLLOW',
  Fetch = 'FETCH',
  Dance = 'DANCE',
  RollOver = 'ROLL_OVER',
  ShakePaw = 'SHAKE_PAW',
  MoveTo = 'MOVE_TO',
  Scale = 'SCALE',
}

export const ALL_COMMAND_ACTIONS: readonly CommandAction[] = Object.freeze(
  Object.values(CommandAction),
);

export function isCommandAction(value: unknown): value is CommandAction {
  return typeof value === 'string' && ALL_COMMAND_ACTIONS.includes(value as CommandAction);
}

/** Named things in the scene a command can point at (`MOVE_TO ball`). */
export type CommandTarget = string;

export interface CommandParameters {
  /** Repeat count, e.g. "اقفز مرتين" -> JUMP x2. */
  readonly count?: number;
  /** Multiplier for SCALE. */
  readonly factor?: number;
  /** Seconds, for timed actions such as WALK. */
  readonly duration?: number;
}

/**
 * A single, fully-resolved instruction. This is the only shape the executor accepts.
 * Deliberately plain data: it can be logged, queued, serialized and unit-tested.
 */
export interface GameCommand {
  readonly action: CommandAction;
  /** Animal id from `config/animals.ts`. Omitted means "the active animal". */
  readonly animal?: string;
  readonly target?: CommandTarget;
  readonly parameters?: CommandParameters;
}

/** Where a command came from — used for UI feedback and analytics, never for control flow. */
export enum CommandSource {
  Voice = 'voice',
  AI = 'ai',
  UI = 'ui',
  Script = 'script',
}

export interface CommandRequest {
  readonly commands: readonly GameCommand[];
  readonly source: CommandSource;
  /** Raw utterance, when the request came from speech. Kept for UI display only. */
  readonly transcript?: string;
  readonly confidence?: number;
}

export enum CommandFailureReason {
  UnknownAnimal = 'unknown-animal',
  UnsupportedAction = 'unsupported-action',
  MissingTarget = 'missing-target',
  NotReady = 'not-ready',
  Interrupted = 'interrupted',
  InternalError = 'internal-error',
}

export type CommandOutcome =
  | { readonly ok: true; readonly command: GameCommand }
  | {
      readonly ok: false;
      readonly command: GameCommand;
      readonly reason: CommandFailureReason;
      readonly detail?: string;
    };
