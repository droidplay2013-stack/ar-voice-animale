import type { GameCommand } from './Command';

export interface ParseResult {
  readonly commands: readonly GameCommand[];
  /** 0..1. Local parser reports keyword-match strength; AI parser reports its own. */
  readonly confidence: number;
  /** Human-readable reason when `commands` is empty. Shown to the child as "لم أفهم". */
  readonly unmatchedText?: string;
}

export const EMPTY_PARSE_RESULT: ParseResult = Object.freeze({ commands: [], confidence: 0 });

/**
 * Turns Arabic text into commands. Implemented twice:
 *  - `LocalCommandParser`  (phase 8) — offline keyword matching, always available.
 *  - `AICommandParser`     (phase 11) — Claude via a backend proxy, optional.
 *
 * Async so the AI implementation fits the same contract as the offline one.
 */
export interface CommandParser {
  readonly id: string;
  parse(text: string): Promise<ParseResult>;
}
