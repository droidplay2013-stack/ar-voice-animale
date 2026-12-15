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

  constructor(private readonly onHandlerError: (event: keyof M, error: unknown) => void = () => {}) {}

  on<K extends keyof M>(event: K, handler: EventHandler<M[K]>): Subscription {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as EventHandler<never>);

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

  clear(): void {
    this.handlers.clear();
  }
}
