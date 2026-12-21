import { describe, expect, it, vi } from 'vitest';
import { EventBus } from './EventBus';

interface TestEvents {
  ping: { value: number };
  pong: Record<string, never>;
}

describe('EventBus', () => {
  it('delivers payloads to every subscriber', () => {
    const bus = new EventBus<TestEvents>();
    const first = vi.fn();
    const second = vi.fn();
    bus.on('ping', first);
    bus.on('ping', second);

    bus.emit('ping', { value: 7 });

    expect(first).toHaveBeenCalledWith({ value: 7 });
    expect(second).toHaveBeenCalledWith({ value: 7 });
  });

  it('stops delivering after unsubscribe', () => {
    const bus = new EventBus<TestEvents>();
    const handler = vi.fn();
    const sub = bus.on('ping', handler);

    sub.unsubscribe();
    bus.emit('ping', { value: 1 });

    expect(handler).not.toHaveBeenCalled();
    expect(bus.listenerCount('ping')).toBe(0);
  });

  it('runs `once` handlers a single time', () => {
    const bus = new EventBus<TestEvents>();
    const handler = vi.fn();
    bus.once('ping', handler);

    bus.emit('ping', { value: 1 });
    bus.emit('ping', { value: 2 });

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('isolates a throwing handler so other subsystems still receive the event', () => {
    const onError = vi.fn();
    const bus = new EventBus<TestEvents>(onError);
    const healthy = vi.fn();
    bus.on('ping', () => {
      throw new Error('boom');
    });
    bus.on('ping', healthy);

    bus.emit('ping', { value: 1 });

    expect(healthy).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith('ping', expect.any(Error));
  });

  it('tolerates unsubscribing during emit', () => {
    const bus = new EventBus<TestEvents>();
    const second = vi.fn();
    const subSecond = bus.on('ping', second);
    bus.on('ping', () => subSecond.unsubscribe());

    expect(() => bus.emit('ping', { value: 1 })).not.toThrow();
  });

  describe('standing facts', () => {
    it('catches a late subscriber up on a remembered event', () => {
      // **The whole reason this exists.** A screen is mounted on
      // `state:changed`, which is emitted after the mode has finished opening —
      // and opening the mode is where the game says whether it can hear. The
      // screen was built a moment too late to ever hear it, and on the
      // press-to-talk engine no second announcement was ever coming.
      const bus = new EventBus<TestEvents>();
      bus.remember('ping');
      bus.emit('ping', { value: 7 });

      const late = vi.fn();
      bus.on('ping', late);

      expect(late, 'the screen never learned what it had missed').toHaveBeenCalledWith({ value: 7 });
      expect(late).toHaveBeenCalledTimes(1);
    });

    it('remembers a fact nobody was listening for', () => {
      // The early return for «no handlers» used to come first, which is exactly
      // backwards: a fact with no listener yet is the one worth keeping.
      const bus = new EventBus<TestEvents>();
      bus.remember('ping');
      expect(bus.listenerCount('ping')).toBe(0);

      bus.emit('ping', { value: 3 });
      const late = vi.fn();
      bus.on('ping', late);

      expect(late).toHaveBeenCalledWith({ value: 3 });
    });

    it('catches up on the latest value only, not the whole history', () => {
      const bus = new EventBus<TestEvents>();
      bus.remember('ping');
      bus.emit('ping', { value: 1 });
      bus.emit('ping', { value: 2 });

      const late = vi.fn();
      bus.on('ping', late);

      expect(late).toHaveBeenCalledTimes(1);
      expect(late).toHaveBeenCalledWith({ value: 2 });
    });

    it('leaves ordinary events as moments a late listener has missed', () => {
      // Most events here are moments — a letter answered, a clap heard — and
      // replaying those to a screen that opens later would be a lie.
      const bus = new EventBus<TestEvents>();
      bus.emit('ping', { value: 1 });

      const late = vi.fn();
      bus.on('ping', late);

      expect(late).not.toHaveBeenCalled();
    });

    it('forgets a fact that has stopped standing, and still remembers the event', () => {
      const bus = new EventBus<TestEvents>();
      bus.remember('ping');
      bus.emit('ping', { value: 1 });
      bus.forget('ping');

      const late = vi.fn();
      bus.on('ping', late);
      expect(late, 'a new mode inherited the old one\u2019s state').not.toHaveBeenCalled();

      bus.emit('ping', { value: 9 });
      const later = vi.fn();
      bus.on('ping', later);
      expect(later, 'forgetting also stopped it remembering').toHaveBeenCalledWith({ value: 9 });
    });

    it('isolates a handler that throws while catching up', () => {
      const seen: unknown[] = [];
      const bus = new EventBus<TestEvents>((event) => seen.push(event));
      bus.remember('ping');
      bus.emit('ping', { value: 1 });

      expect(() =>
        bus.on('ping', () => {
          throw new Error('a screen mid-construction');
        }),
      ).not.toThrow();
      expect(seen).toEqual(['ping']);
    });
  });
});
