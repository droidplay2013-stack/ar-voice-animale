/**
 * Types for the listening proxy.
 *
 * The proxy itself is plain JavaScript so it can be dropped into any serverless
 * host without a build step; this file is what lets the vite dev middleware and
 * the tests consume it with the rest of the project's strictness intact.
 */

export interface ListenResult {
  /** What the service heard. Empty when it heard nothing in the clip. */
  readonly text: string;
  /** The language it thought it was, e.g. `ara`. Absent when not reported. */
  readonly language?: string;
  /** How sure it was of the language, 0 to 1. Absent when not reported. */
  readonly confidence?: number;
}

export declare function withinRateLimit(address: string, now?: number): boolean;

/** Whether the configured key actually works, asked of the service and cached. */
export declare function keyWorks(options?: {
  apiKey?: string;
  now?: number;
  fresh?: boolean;
  fetch?: typeof fetch;
}): Promise<boolean>;

export declare function forgetReadiness(): void;

/** The validated `lang` query a request carried, if any. */
export declare function languageFrom(url: unknown): string | undefined;

export declare function handleListen(
  audio: Uint8Array | undefined,
  type: string | undefined,
  options?: { apiKey?: string; model?: string; language?: string; fetch?: typeof fetch },
): Promise<{ status: number; body: ListenResult | { error: string; detail?: string } }>;

/**
 * Reads the request body, whether the host left it as a stream or had already
 * read it onto `req.body`.
 */
export declare function readAudioBody(req: {
  body?: unknown;
  [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array>;
}): Promise<Uint8Array>;

declare function handler(req: unknown, res: unknown): Promise<void>;
export default handler;
