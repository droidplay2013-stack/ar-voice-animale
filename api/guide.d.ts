/**
 * Types for the guide proxy.
 *
 * The proxy itself is plain JavaScript so that it can be dropped into any
 * serverless host without a build step; this file is what lets the vite dev
 * middleware and the drift test consume it with the rest of the project's
 * strictness intact.
 */

/** Every id the genie may name, mirroring `src/config/drawables.ts`. */
export declare const DRAWABLE_IDS: readonly string[];
export declare const MODEL: string;
export declare const MAX_TOKENS: number;
export declare const SYSTEM_PROMPT: string;

/** The replies the genie can say, each with when it applies, for the model. */
export declare const REPLY_IDS: Readonly<Record<string, string>>;
/** The prompt for choosing one of them, which is a classifying job. */
export declare const REPLY_SYSTEM_PROMPT: string;

export interface GuideProxyRequest {
  readonly kind: 'greet' | 'respond' | 'reply';
  readonly choice?: string;
  /** What the child said, on a `reply` request and only there. */
  readonly said?: string;
  readonly history: readonly { readonly chose?: string; readonly said: string }[];
}

export declare function readRequest(body: unknown): {
  request?: GuideProxyRequest;
  error?: string;
};

export declare function buildMessages(
  request: GuideProxyRequest,
): { role: 'user' | 'assistant'; content: string }[];

export declare function extractTurn(completion: unknown): Record<string, unknown> | undefined;

export declare function withinRateLimit(address: string, now?: number): boolean;

export declare function handleGuide(
  body: unknown,
  options?: { apiKey?: string; model?: string; fetch?: typeof fetch },
): Promise<{ status: number; body: unknown }>;

declare function handler(req: unknown, res: unknown): Promise<void>;
export default handler;
