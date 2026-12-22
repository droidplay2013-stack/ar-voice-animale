import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BoardWatcher } from './BoardWatcher';
import { parseReading } from './boardReadings';
import type { SampleSource } from './ArduinoTransport';

/** A microphone that records every demand made of it. */
function microphone(rate = 48_000) {
  return {
    sampleRate: rate as number | undefined,
    refusedBecause: undefined,
    started: 0,
    released: 0,
    disposed: 0,
    windows: 0,
    tone: 0,
    start(): Promise<boolean> {
      this.started += 1;
      return Promise.resolve(true);
    },
    rawWindow(count: number): Float32Array | undefined {
      this.windows += 1;
      if (this.tone === 0) return new Float32Array(count);
      const samples = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        samples[i] = 0.6 * Math.sin((2 * Math.PI * this.tone * i) / rate);
      }
      return samples;
    },
    release(): void {
      this.released += 1;
    },
    dispose(): void {
      this.disposed += 1;
    },
  };
}

/**
 * The simulated board, watching the game's microphone and deciding nothing.
 *
 * **Why it exists at all.** The game plays on the phone's microphone and only
 * on the microphone — a board was allowed to decide the effects once, and it
 * cost a laptop its letter and a phone its four noises. But a demonstration
 * that lives only on the start page cannot be seen while the game is being
 * played, and that is what was asked for.
 *
 * So the one property that makes this safe, and the one these tests exist for:
 * **it borrows the device and never owns it.** Everything else here is detail.
 */
describe('the board watching from inside the game', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('never starts, releases or disposes the microphone', async () => {
    // **The decisive one.** The device belongs to the game and to its handover
    // with the speech recogniser. A watcher that closed it would take the
    // microphone out from under the round it is decorating, and the child would
    // simply stop being heard with nothing on screen to say why.
    const mic = microphone();
    const watcher = new BoardWatcher(mic as unknown as SampleSource, 20);

    watcher.start();
    await vi.advanceTimersByTimeAsync(200);
    watcher.stop();

    expect(mic.started).toBe(0);
    expect(mic.released).toBe(0);
    expect(mic.disposed).toBe(0);
    // It did read, though — otherwise this would pass by doing nothing at all.
    expect(mic.windows).toBeGreaterThan(0);
  });

  it('says nothing before the board has said anything', () => {
    // Absent rather than empty, so the panel that reads this cannot appear over
    // a board that is not running.
    const watcher = new BoardWatcher(microphone() as unknown as SampleSource, 20);

    expect(watcher.monitor).toBeUndefined();
  });

  it('prints the board’s own protocol, from the samples it was given', async () => {
    const mic = microphone();
    mic.tone = 1400;
    const watcher = new BoardWatcher(mic as unknown as SampleSource, 20);

    watcher.start();
    await vi.advanceTimersByTimeAsync(200);

    const monitor = watcher.monitor;
    expect(monitor).toBeDefined();
    expect(monitor!.count).toBeGreaterThan(0);

    const last = monitor!.lines.at(-1)!;
    const reading = parseReading(last);
    expect(reading, last).toBeDefined();
    // A 1.4 kHz tone crosses a 20 ms window's midpoint 56 times, whatever the
    // sample rate — so this is the room, measured, and not a fixed string.
    expect(reading!.zcr).toBeGreaterThan(40);
    expect(reading!.level).toBeGreaterThan(0);
    watcher.stop();
  });

  it('keeps a short tail rather than every line it ever read', async () => {
    // Fifty lines a second. A panel showing all of them is a blur and a leak.
    const mic = microphone();
    mic.tone = 1400;
    const watcher = new BoardWatcher(mic as unknown as SampleSource, 20);

    watcher.start();
    await vi.advanceTimersByTimeAsync(1000);

    expect(watcher.monitor!.lines.length).toBeLessThanOrEqual(6);
    // The count is the whole history even though the tail is not.
    expect(watcher.monitor!.count).toBeGreaterThan(6);
    watcher.stop();
  });

  it('stops reading, and forgets, when it is stopped', async () => {
    const mic = microphone();
    mic.tone = 1400;
    const watcher = new BoardWatcher(mic as unknown as SampleSource, 20);

    watcher.start();
    await vi.advanceTimersByTimeAsync(200);
    watcher.stop();

    expect(watcher.monitor).toBeUndefined();
    const readsWhenStopped = mic.windows;
    await vi.advanceTimersByTimeAsync(400);
    expect(mic.windows).toBe(readsWhenStopped);
  });

  it('waits quietly while the microphone is lent to the recogniser', async () => {
    // Between questions the stream goes and `rawWindow` reports nothing. That
    // is an ordinary turn, not a fault: the watcher simply has no window to
    // read, and must not throw or publish a line it did not measure.
    const mic = microphone();
    mic.tone = 1400;
    const watcher = new BoardWatcher(mic as unknown as SampleSource, 20);
    watcher.start();
    await vi.advanceTimersByTimeAsync(100);
    const whileHeld = watcher.monitor!.count;

    mic.rawWindow = () => undefined;
    await vi.advanceTimersByTimeAsync(200);

    expect(watcher.monitor!.count).toBe(whileHeld);
    watcher.stop();
  });

  it('survives a microphone with no sample rate yet', () => {
    const mic = microphone();
    mic.sampleRate = undefined;
    const watcher = new BoardWatcher(mic as unknown as SampleSource, 20);

    expect(() => watcher.start()).not.toThrow();
    expect(watcher.monitor).toBeUndefined();
    watcher.stop();
  });

  it('can be started twice without running twice', async () => {
    const mic = microphone();
    mic.tone = 1400;
    const watcher = new BoardWatcher(mic as unknown as SampleSource, 20);

    watcher.start();
    watcher.start();
    await vi.advanceTimersByTimeAsync(200);
    const once = watcher.monitor!.count;
    watcher.stop();

    const fresh = new BoardWatcher(microphone() as unknown as SampleSource, 20);
    fresh.start();
    await vi.advanceTimersByTimeAsync(200);
    // Within a line either way: two timers would roughly double it.
    expect(once).toBeLessThan(20);
    fresh.stop();
  });
});

describe('the game, and where its ears come from', () => {
  it('borrows the microphone for the board and owns it for the game', async () => {
    // Read from the source: the ownership rule is the whole safety of this
    // feature, and nothing on screen would show it being broken until a child
    // stopped being heard.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const game = readFileSync(join(process.cwd(), 'src/app/Game.ts'), 'utf8');
    const watch = game.slice(game.indexOf('private watchTheBoard'));
    const body = watch.slice(0, watch.indexOf('\n  }'));

    expect(body).toContain('new BoardWatcher(');
    // It hands over the live room and nothing else: no second microphone.
    expect(body).not.toContain('new MicLevel');
    expect(body).not.toContain('.release()');
    expect(body).not.toContain('.dispose()');
  });
});
