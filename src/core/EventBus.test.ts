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
});
