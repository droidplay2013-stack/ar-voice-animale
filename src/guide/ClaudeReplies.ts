import type { Logger } from '@/core/Logger';
import { isReplyId, type ReplyId } from '@/config/replyLines';

/**
 * Asks the proxy which of the genie's recorded replies fits what a child said.
 *
 * **Only when the local matcher has already failed.** A correct answer never
 * leaves the phone: `hearLetter` settles it in microseconds and the question
 * moves on. This is for the sentence that was not an answer — «بدي مي», «ما
 * بعرف», «مرحبا فوفو» — where the game's own reply has always been the same
 * «لم أسمعك جيداً» whatever the child actually said, and where a second of
 * waiting buys an answer instead of a repeat.
 *
 * It returns an **id**, never a sentence. The model classifies; the game owns
 * what is said and has the recording for it. See `config/replyLines.ts` for
 * why that is the shape, and `docs/AI.md` for the rule it follows.
 *
 * Fails to nothing, always. No network, no proxy, no key, a slow answer, a
 * model that returned something unrecognised — every one of them leaves the
 * caller to say its scripted line, which is what it said before this existed.
 */

/** Past this there is no point waiting: the child has gone quiet or moved on. */
const TIMEOUT_MS = 2500;

/**
 * How many failures before it stops asking for the rest of the session.
 *
 * The same bargain `ClaudeGuideBrain` makes. A proxy that is not there answers
 * instantly and harmlessly, but a *slow* one costs the child this wait on
 * every unanswered question, and three of those is enough to know.
 */
const FAILURES_BEFORE_GIVING_UP = 3;

export interface ClaudeRepliesOptions {
  readonly proxyUrl: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

export class ClaudeReplies {
  private readonly logger: Logger;
  private readonly options: ClaudeRepliesOptions;
  private readonly fetchImpl: typeof fetch;
  private failures = 0;

  constructor(logger: Logger, options: ClaudeRepliesOptions) {
    this.logger = logger.child('ClaudeReplies');
    this.options = options;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
  }

  /** False once it has failed enough times to stop being worth the wait. */
  get isReachable(): boolean {
    return this.failures < FAILURES_BEFORE_GIVING_UP;
  }

  async forWhatWasSaid(said: string): Promise<ReplyId | undefined> {
    const words = said.trim();
    if (!words || !this.isReachable || !this.fetchImpl) return undefined;

    // `AbortSignal.timeout` would be neater but is missing on enough Android
    // WebViews to be worth doing by hand — the same reason as in the brain.
    const controller = new AbortController();
    const expiry = setTimeout(() => controller.abort(), this.options.timeoutMs ?? TIMEOUT_MS);

    try {
      const response = await this.fetchImpl(this.options.proxyUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'reply', said: words }),
        signal: controller.signal,
      });
      if (!response.ok) {
        this.failures += 1;
        this.logger.info(`the proxy answered ${response.status}`);
        return undefined;
      }

      const body: unknown = await response.json();
      const reply = (body as { reply?: unknown } | null)?.reply;
      // Checked again here, after the proxy checked it. The two copies of the
      // list can drift — a line removed from the game and left in the proxy —
      // and an id with no recording behind it would reach the child as silence.
      if (!isReplyId(reply)) {
        this.failures += 1;
        this.logger.info('the proxy named a reply this game does not have');
        return undefined;
      }

      this.failures = 0;
      return reply;
    } catch {
      this.failures += 1;
      this.logger.info('the proxy could not be reached');
      return undefined;
    } finally {
      clearTimeout(expiry);
    }
  }
}
