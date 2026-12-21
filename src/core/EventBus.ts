import type { Disposable } from './Disposable';

/**
 * An event map is any interface of `eventName: payloadType` members
 * (see `core/events/GameEvents.ts`). Interfaces have no index signature, so the
 * constraint is `object` rather than `Record<string, unknown>`.
 */
export type EventMap = object;
export type EventHandler<T> = (payload: T) => void;

export interface Subscription extends Disposable {
  /** Alias for `dispose()`, reads better at call sites. */
  unsubscribe(): void;
}

/**
 * Minimal typed publish/subscribe hub.
 *
 * Subsystems never import each other; they exchange events described by a single
 * event map (see `core/events/GameEvents.ts`). The map makes payloads type-safe:
 * `bus.emit('voice:result', { ... })` fails to compile if the payload is wrong.
 *
 * A handler that throws is logged and isolated so one broken listener cannot
 * take down the emitter (error-handling rule: subsystems fail independently).
 */
export class EventBus<M extends EventMap> {
  private readonly handlers = new Map<keyof M, Set<EventHandler<never>>>();
  /** The last payload of each remembered event. See `remember`. */
  private readonly remembered = new Map<keyof M, unknown>();
  private readonly isRemembered = new Set<keyof M>();

  constructor(private readonly onHandlerError: (event: keyof M, error: unknown) => void = () => {}) {}

  /**
   * Marks an event as a **standing fact** rather than a moment.
   *
   * A remembered event's last payload is handed to every new subscriber at the
   * moment it subscribes. Most events here are moments — a letter answered, a
   * clap heard — and a late listener has rightly missed them. A few are not:
   * «the game can hear» and «the game is not listening right now» are true
   * until something changes them, and a listener that arrives afterwards needs
   * them just as much as one that was already there.
   *
   * **The bug this exists for.** A screen is mounted on `state:changed`, which
   * `App` emits *after* `game.startAR()` has resolved — and opening a mode is
   * where the game announces whether it can hear and whether it is listening.
   * So the screen was built a moment too late to ever hear it.
   *
   * That was survivable while the ears opened by themselves: the first question
   * emitted a second «listening» that the mounted screen did hear, and the chip
   * appeared. On the browser's recogniser nothing opens the ears but the chip
   * itself, so there was no second event, the chip never appeared, and the
   * child was left with no way to tell the game to listen. The mode was simply
   * deaf, on both alphabets and with the dog — «ما بتيجي اضغط لتتحدث».
   *
   * The screens' own comments had already named the hazard («visibility cannot
   * hang on `voice:availability` alone: that is emitted while the session is
   * opening, which can be before this screen exists to hear it») and worked
   * around it one screen at a time. This fixes the cause instead.
   *
   * Replayed synchronously, inside `on`, so a handler runs before the rest of
   * the subscriber's constructor. Every handler of a remembered event must
   * therefore touch only things declared above its own `on` call — true of all
   * three screens, and the reason this is opt-in per event rather than the
   * bus's default.
   */
  remember<K extends keyof M>(...events: readonly K[]): void {
    for (const event of events) this.isRemembered.add(event);
  }

  on<K extends keyof M>(event: K, handler: EventHandler<M[K]>): Subscription {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as EventHandler<never>);

    if (this.remembered.has(event)) {
      try {
        handler(this.remembered.get(event) as M[K]);
      } catch (error) {
        // Isolated exactly as an ordinary emit is: a screen that throws while
        // catching up must not take down whatever was subscribing it.
        this.onHandlerError(event, error);
      }
    }

    const dispose = (): void => {
      this.handlers.get(event)?.delete(handler as EventHandler<never>);
    };
    return { dispose, unsubscribe: dispose };
  }

  once<K extends keyof M>(event: K, handler: EventHandler<M[K]>): Subscription {
    const sub = this.on(event, (payload) => {
      sub.dispose();
      handler(payload);
    });
    return sub;
  }

  emit<K extends keyof M>(event: K, payload: M[K]): void {
    // Before the early return below: a fact nobody is listening for yet is
    // precisely the one worth keeping, and it is the whole point of this.
    if (this.isRemembered.has(event)) this.remembered.set(event, payload);

    const set = this.handlers.get(event);
    if (!set || set.size === 0) return;
    // Copy: handlers may subscribe/unsubscribe while we iterate.
    for (const handler of [...set]) {
      try {
        (handler as EventHandler<M[K]>)(payload);
      } catch (error) {
        this.onHandlerError(event, error);
      }
    }
  }

  listenerCount<K extends keyof M>(event: K): number {
    return this.handlers.get(event)?.size ?? 0;
  }

  /**
   * Forgets a remembered event's last payload, leaving it still remembered.
   *
   * For a fact that stops being true when nothing is asserting it — a mode
   * closing, so that the next one's screen does not open onto the last one's
   * answer.
   */
  forget<K extends keyof M>(...events: readonly K[]): void {
    for (const event of events) this.remembered.delete(event);
  }

  clear(): void {
    this.handlers.clear();
    this.remembered.clear();
  }
}
