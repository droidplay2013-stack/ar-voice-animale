import type { Drawable } from '@/config/drawables';
import type { Logger } from '@/core/Logger';
import type { GuideBrain, GuideTurn } from './GuideBrain';
import { parseGuideTurn } from './guideTurnContract';

/**
 * The genie's mind, when there is a network.
 *
 * It does not replace `ScriptedGuideBrain` — it sits in front of it. Every call
 * that is slow, refused, malformed or simply unlucky returns whatever the
 * scripted brain would have said, so the worst case is the game as it was
 * before this file existed. **The child never sees an error**, and there is no
 * state in which the genie is silent because a service is down.
 *
 * ### The key is not here
 *
 * There is no API key in this file and there must never be one. Every `VITE_*`
 * variable is inlined into the public bundle, so a key in the frontend is a
 * published key. This talks to a backend proxy that holds it server-side
 * (`api/guide.js`, and `docs/AI.md` for why).
 *
 * ### What comes back is data
 *
 * The response goes through `parseGuideTurn` and nothing else. The model picks
 * an *id*; the glyph is looked up in the game's own table. No `eval`, no
 * dispatch by string, no path from a model's text to anything that runs.
 */

export interface ClaudeGuideBrainOptions {
  /** Where the proxy lives. Public by design: an endpoint, not a secret. */
  readonly proxyUrl: string;
  /** How long a child will wait before the scripted answer is better. */
  readonly timeoutMs: number;
  /** Answers every question this one cannot. Required, not optional. */
  readonly fallback: GuideBrain;
  readonly logger: Logger;
  /** Injectable for tests; defaults to the global. */
  readonly fetch?: typeof fetch;
}

/**
 * Consecutive failures before this brain stops trying for the rest of the
 * session.
 *
 * Without it, a game opened with no proxy deployed pays the full timeout on
 * every single turn — the child waits four seconds to be told nothing. Two
 * strikes is enough to tell a missing backend from one dropped request, and the
 * scripted brain is a complete game on its own, so giving up costs nothing.
 */
const GIVE_UP_AFTER = 2;

/** How much of the conversation travels with each request. */
const HISTORY_LIMIT = 8;

interface HistoryEntry {
  /** What the child did, if anything: the id of what they chose. */
  readonly chose?: string;
  /** What the genie said back. */
  readonly said: string;
}

export class ClaudeGuideBrain implements GuideBrain {
  readonly id = 'claude';

  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;
  private readonly history: HistoryEntry[] = [];
  private failures = 0;

  constructor(private readonly options: ClaudeGuideBrainOptions) {
    this.logger = options.logger.child('ClaudeGuideBrain');
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** False once the proxy has failed enough times to stop being asked. */
  get isReachable(): boolean {
    return this.failures < GIVE_UP_AFTER;
  }

  greet(): Promise<GuideTurn> {
    // **Never over the network.**
    //
    // The greeting is the one line with no earlier turn to hide a delay
    // behind — the game preloads it for exactly that reason — and it used to
    // wait on a proxy call that, with no key configured, can only ever fail.
    // Up to four seconds of a genie standing in the room saying nothing, while
    // `pending` refuses the taps of a child who has given up waiting for him.
    // Reported as «في ارسم لي المساعد لا يعرف عن نفسه».
    //
    // Nothing is lost by scripting it. The model's part in this mode is
    // choosing what to say *about a drawing* and what to offer next; a
    // greeting has no drawing to be about, and the proxy would be picking from
    // the same closed list of lines that the fallback picks from. Every later
    // turn still goes through `ask`.
    return this.options.fallback.greet().then((turn) => this.remember(turn, undefined));
  }

  respondTo(choice: Drawable): Promise<GuideTurn> {
    return this.ask({ kind: 'respond', choice: choice.id }, () =>
      this.options.fallback.respondTo(choice),
    );
  }

  private async ask(
    request: { kind: 'greet' | 'respond'; choice?: string },
    fallback: () => Promise<GuideTurn>,
  ): Promise<GuideTurn> {
    if (!this.isReachable) return this.remember(await fallback(), request.choice);

    const turn = await this.tryProxy(request);
    if (turn) {
      this.failures = 0;
      return this.remember(turn, request.choice);
    }

    this.failures++;
    if (this.failures === GIVE_UP_AFTER) {
      this.logger.warn('the proxy is not answering; the genie stays scripted for this session');
    }
    return this.remember(await fallback(), request.choice);
  }

  /** One attempt. Returns nothing on any failure at all — never throws. */
  private async tryProxy(request: {
    kind: 'greet' | 'respond';
    choice?: string;
  }): Promise<GuideTurn | undefined> {
    // A hung request is worse than a refused one: the child is looking at a
    // genie that has stopped talking. `AbortSignal.timeout` would be neater but
    // is missing on enough Android WebViews to be worth doing by hand.
    const controller = new AbortController();
    const expiry = setTimeout(() => controller.abort(), this.options.timeoutMs);

    try {
      const response = await this.fetchImpl(this.options.proxyUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: request.kind,
          ...(request.choice ? { choice: request.choice } : {}),
          history: this.history.slice(-HISTORY_LIMIT),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        this.logger.info(`the proxy answered ${response.status}`);
        return undefined;
      }

      const turn = parseGuideTurn(await response.json());
      if (!turn) this.logger.info('the proxy returned something the game cannot use');
      return turn;
    } catch (error) {
      this.logger.info('the proxy could not be reached', error);
      return undefined;
    } finally {
      clearTimeout(expiry);
    }
  }

  /**
   * Keeps the thread of the conversation, whichever brain answered.
   *
   * The fallback's turns are recorded too, so a session that loses the network
   * for one turn and gets it back does not hand the model a conversation with a
   * hole in it — from the model's side the genie simply kept talking.
   */
  private remember(turn: GuideTurn, chose: string | undefined): GuideTurn {
    this.history.push({ ...(chose ? { chose } : {}), said: turn.line });
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
    return turn;
  }
}
