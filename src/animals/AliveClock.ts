/**
 * What the dog does when nobody has asked it to do anything.
 *
 * Between commands the dog played `Idle` and nothing else, so a child who said
 * nothing watched a stationary model — and a stationary model is a statue
 * however good its idle loop is. What makes an animal read as alive is that it
 * acts when nobody asked it to. Asked for as «أريد للكلب أن ينبح ويتفاعل مع
 * الطفل ليبين أنه حي».
 *
 * No timers of its own: it is driven from the frame loop, like `CommandLesson`
 * next door, so every decision here is tested without waiting for any of it.
 */

/** How long the dog waits between acting of its own accord. */
export const ALIVE_GAP_MIN = 6;
export const ALIVE_GAP_MAX = 11;

export type AliveAction = 'bark' | 'hop' | 'nothing';

export interface AliveWorld {
  /** The genie is saying something. */
  readonly talking: boolean;
  /** The dog is already walking, hopping or spinning. */
  readonly moving: boolean;
  /** This animal has bark sounds at all. */
  readonly canBark: boolean;
  /**
   * The dog is off its feet — sitting, or lying down.
   *
   * It still amuses itself, but not by jumping: «عندما ينام يقفز تلقائيا لا
   * نريد». A child who has just told a dog to lie down and watched it bounce
   * off the floor has been told that the word did not take.
   */
  readonly settled: boolean;
}

export class AliveClock {
  private waiting: number;
  /** Alternates, so he never barks twice running. */
  private barksNext = false;

  /**
   * @param random how a new wait is chosen; injected so the tests are not a
   *   coin toss. A fixed interval is the one thing that tells a child a machine
   *   is behind it — an animal that barks every eight seconds exactly is a
   *   metronome with fur — so the real one is random and the test one is not.
   */
  constructor(private readonly random: () => number = Math.random) {
    this.waiting = this.nextGap();
  }

  /** Seconds left before the next act, for tests and for the log. */
  get waitingFor(): number {
    return this.waiting;
  }

  tick(delta: number, world: AliveWorld): AliveAction {
    // The clock restarts rather than carrying on, so he never acts in the
    // half-second after a line ends — which would read as talking back. And a
    // hop on top of a walk fights the walk.
    if (world.talking || world.moving) {
      this.waiting = this.nextGap();
      return 'nothing';
    }

    this.waiting -= delta;
    if (this.waiting > 0) return 'nothing';

    this.waiting = this.nextGap();
    this.barksNext = !this.barksNext;

    // Barks and hops alternate: two barks running sound like a loop, while a
    // bark and then a bounce reads as a dog amusing itself. A silent animal
    // hops every time rather than standing still every other turn.
    if (this.barksNext && world.canBark) return 'bark';
    // A dog on the floor barks from the floor, and does not get up to bounce.
    // It is never silent *and* settled in this project — the dog has barks —
    // but an animal added later without them simply stays as it was put.
    if (world.settled) return world.canBark ? 'bark' : 'nothing';
    return 'hop';
  }

  private nextGap(): number {
    return ALIVE_GAP_MIN + this.random() * (ALIVE_GAP_MAX - ALIVE_GAP_MIN);
  }
}
