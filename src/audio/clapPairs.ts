/**
 * One clap or two, decided by waiting.
 *
 * «التصفيق مرة يجعله يجلس . التصفيق مرتين يجعله يتدحرج» — and the first clap
 * of a pair is indistinguishable from a clap on its own. There is no feature
 * of the sound that tells them apart, only what happens next, so the single
 * must be held for as long as a second could still arrive.
 *
 * Acting at once and treating the second clap as a separate order would mean
 * every roll began with the dog sitting down, which is not a roll, it is a
 * stumble.
 */

/**
 * How long a single clap waits for its partner, in milliseconds.
 *
 * A child's two claps land about 300 ms apart. 450 catches a slow pair; much
 * past half a second and the answer to a single clap stops feeling like an
 * answer at all.
 */
export const DOUBLE_CLAP_MS = 450;

export interface ClapCounter {
  /** A clap was heard. */
  clap(): void;
  /** Forgets a clap still waiting. For when the mode ends mid-pair. */
  cancel(): void;
}

export interface ClapCounterOptions {
  readonly single: () => void;
  readonly double: () => void;
  /** Overridable for tests; defaults to `DOUBLE_CLAP_MS`. */
  readonly wait?: number;
}

export function countClaps(options: ClapCounterOptions): ClapCounter {
  const wait = options.wait ?? DOUBLE_CLAP_MS;
  let waiting: ReturnType<typeof setTimeout> | undefined;

  const cancel = (): void => {
    if (waiting === undefined) return;
    clearTimeout(waiting);
    waiting = undefined;
  };

  return {
    clap: (): void => {
      if (waiting !== undefined) {
        // The second of a pair. The first one's answer never happens.
        cancel();
        options.double();
        return;
      }
      waiting = setTimeout(() => {
        waiting = undefined;
        options.single();
      }, wait);
    },
    cancel,
  };
}
