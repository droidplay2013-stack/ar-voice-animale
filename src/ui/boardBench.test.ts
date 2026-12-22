import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBoardBench } from './boardBench';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { writeRoomSenseSource } from '@/audio/roomSensePreference';
import type { RoomSense } from '@/audio/RoomSense';

const logger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

const run = (bench: { element: HTMLElement }): HTMLButtonElement =>
  bench.element.querySelector('.bench__run') as HTMLButtonElement;
const status = (bench: { element: HTMLElement }): string =>
  (bench.element.querySelector('.bench__status') as HTMLElement).textContent ?? '';
const lamps = (bench: { element: HTMLElement }): HTMLElement[] =>
  [...bench.element.querySelectorAll('.bench__lamp')] as HTMLElement[];

/**
 * The bench on the start page.
 *
 * Its job is to let somebody check, without starting a camera session, that the
 * chosen ears work and which of them is listening. The tests hold the two
 * things that make it honest: it must not hold the microphone after it is
 * finished, and it must not claim a source it could not open.
 */
describe('the bench on the start page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('offers the four effects by name, before anything is running', () => {
    const bench = createBoardBench(logger());

    expect(lamps(bench).map((lamp) => lamp.textContent)).toEqual([
      'تصفيق',
      'فرقعة',
      'صفير',
      'نفخ',
    ]);
    for (const lamp of lamps(bench)) {
      expect(lamp.classList.contains('bench__lamp--on')).toBe(false);
    }
    bench.stop();
  });

  it('keeps the serial panel hidden until a board is actually sending', () => {
    const bench = createBoardBench(logger());
    const panel = bench.element.querySelector('.board') as HTMLElement;

    expect(panel).not.toBeNull();
    expect(panel.hasAttribute('hidden')).toBe(true);
    bench.stop();
  });

  it('says plainly when there is no source to open', async () => {
    // There is no microphone and no Web Serial in a test DOM, so every source
    // refuses. A bench that showed a stream anyway would be a bench that lies.
    writeRoomSenseSource('simulated');
    const bench = createBoardBench(logger());

    run(bench).click();
    await vi.runOnlyPendingTimersAsync();
    await Promise.resolve();

    expect(status(bench)).not.toBe('اللوحة تُرسل الآن');
    expect((bench.element.querySelector('.board') as HTMLElement).hasAttribute('hidden')).toBe(
      true,
    );
    bench.stop();
  });

  it('goes back to resting after it is stopped', () => {
    // **The one that matters.** It holds the microphone while it runs, and the
    // speech recogniser wants the same device: a bench left running when the
    // screen goes would leave the next mode quietly deaf, with nothing saying
    // the start page was to blame.
    writeRoomSenseSource('simulated');
    const bench = createBoardBench(logger());

    run(bench).click();
    bench.stop();

    expect(run(bench).classList.contains('bench__run--on')).toBe(false);
    expect(status(bench)).toBe('اضغط للتجربة');
    expect((bench.element.querySelector('.board') as HTMLElement).hasAttribute('hidden')).toBe(
      true,
    );
  });

  it('lets the microphone go when it is stopped, having taken it', async () => {
    // **The decisive one.** In a test DOM every real source refuses to open, so
    // every other test here would pass a `stop()` that released nothing — and
    // that is precisely the bug which leaves the next mode deaf. So the ears
    // are stood in for, opened for real, and asked whether they were let go.
    writeRoomSenseSource('simulated');
    const ears = {
      isOpen: true,
      refusedBecause: undefined,
      monitor: { label: 'لوحة اختبار', lines: ['R 8 3 14'], count: 1 },
      stopped: 0,
      disposed: 0,
      start: () => Promise.resolve(true),
      read: () => ({ level: 0, clap: false, snap: false, blow: 0, whistle: 0 }),
      release: () => {},
      stop(): void {
        this.stopped += 1;
      },
      dispose(): void {
        this.disposed += 1;
      },
    };
    const bench = createBoardBench(logger(), () => ears as unknown as RoomSense);

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(status(bench)).toBe('اللوحة تُرسل الآن');

    bench.stop();
    expect(ears.stopped).toBeGreaterThan(0);
    expect(ears.disposed).toBeGreaterThan(0);
  });

  it('shows the board\u2019s own lines once it is running', async () => {
    writeRoomSenseSource('simulated');
    const ears = {
      isOpen: true,
      refusedBecause: undefined,
      monitor: { label: 'أردوينو محاكى', lines: ['R 400 56 520'], count: 42 },
      start: () => Promise.resolve(true),
      read: () => ({ level: 0.5, clap: false, snap: false, blow: 0, whistle: 0.8 }),
      release: () => {},
      stop: () => {},
      dispose: () => {},
    };
    const bench = createBoardBench(logger(), () => ears as unknown as RoomSense);

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(200);

    const panel = bench.element.querySelector('.board') as HTMLElement;
    expect(panel.hasAttribute('hidden')).toBe(false);
    expect(panel.querySelector('.board__stream')?.textContent).toBe('R 400 56 520');
    expect(panel.querySelector('.board__count')?.textContent).toBe('42');
    // And the whistle lamp, which is what the board decided.
    expect(lamps(bench)[2]?.classList.contains('bench__lamp--on')).toBe(true);
    expect(lamps(bench)[0]?.classList.contains('bench__lamp--on')).toBe(false);
    bench.stop();
  });

  it('does not hold a microphone granted after it was stopped', async () => {
    // Granting takes a few hundred ms on a phone — long enough to press the
    // button twice. The device must not be left open with the bench already
    // finished with it and no handle left to close it.
    writeRoomSenseSource('simulated');
    let settle: (ok: boolean) => void = () => {};
    const ears = {
      isOpen: true,
      refusedBecause: undefined,
      monitor: undefined,
      stopped: 0,
      disposed: 0,
      start: () => new Promise<boolean>((resolve) => (settle = resolve)),
      read: () => ({ level: 0, clap: false, snap: false, blow: 0, whistle: 0 }),
      release: () => {},
      stop(): void {
        this.stopped += 1;
      },
      dispose(): void {
        this.disposed += 1;
      },
    };
    const bench = createBoardBench(logger(), () => ears as unknown as RoomSense);

    run(bench).click();
    bench.stop();
    // ...and only now does the browser hand the microphone over.
    settle(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(ears.disposed).toBeGreaterThan(0);
    expect(status(bench)).toBe('اضغط للتجربة');
  });

  it('tests the phone\u2019s microphone with a tick and not with lamps', async () => {
    // «المايكروفون فقط عليه صح انه يعمل». The FFT is not the thing under test
    // here — it is what the whole program already runs on — and four lamps
    // beside it invite an adult to judge it by how brightly they blink.
    localStorage.clear();
    const ears = {
      isOpen: true,
      refusedBecause: undefined,
      monitor: undefined,
      stopped: 0,
      disposed: 0,
      start: () => Promise.resolve(true),
      read: () => ({ level: 0, clap: false, snap: false, blow: 0, whistle: 0 }),
      release: () => {},
      stop(): void {
        this.stopped += 1;
      },
      dispose(): void {
        this.disposed += 1;
      },
    };
    const bench = createBoardBench(logger(), () => ears as unknown as RoomSense);

    expect(run(bench).textContent).toBe('تأكَّد من الميكروفون');
    expect((bench.element.querySelector('.bench__lamps') as HTMLElement).hidden).toBe(true);
    expect((bench.element.querySelector('.bench__meter') as HTMLElement).hidden).toBe(true);

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(status(bench)).toBe('✓ الميكروفون يعمل');
    // And it gave the device straight back: a tick is not worth the recogniser.
    expect(ears.stopped).toBeGreaterThan(0);
    expect(ears.disposed).toBeGreaterThan(0);
    bench.stop();
  });

  it('does not claim the phone\u2019s microphone works when it refused', async () => {
    localStorage.clear();
    const ears = {
      isOpen: false,
      refusedBecause: 'denied' as const,
      monitor: undefined,
      start: () => Promise.resolve(false),
      read: () => ({ level: 0, clap: false, snap: false, blow: 0, whistle: 0 }),
      release: () => {},
      stop: () => {},
      dispose: () => {},
    };
    const bench = createBoardBench(logger(), () => ears as unknown as RoomSense);

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(status(bench)).toBe('رُفض الميكروفون');
    bench.stop();
  });

  it('puts the lamps back when a board is chosen again', () => {
    // The switch is above the bench and changes under it. A bench that kept the
    // phone's shape would hide the board's lamps while the board was sending.
    localStorage.clear();
    const bench = createBoardBench(logger());
    expect((bench.element.querySelector('.bench__lamps') as HTMLElement).hidden).toBe(true);

    writeRoomSenseSource('simulated');
    bench.retune();

    expect((bench.element.querySelector('.bench__lamps') as HTMLElement).hidden).toBe(false);
    expect(run(bench).textContent).toBe('جرّب المؤثّرات');
    bench.stop();
  });

  it('can be stopped twice, and before it ever started', () => {
    const bench = createBoardBench(logger());
    expect(() => {
      bench.stop();
      bench.stop();
    }).not.toThrow();
  });
});

describe('the screen that holds the bench', () => {
  it('stops it when the screen is taken down', async () => {
    // Read from the source rather than mimed: the cleanup is the whole reason
    // the bench returns a `stop` at all, and a screen that forgot to call it
    // would pass every other test here.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const menu = readFileSync(join(process.cwd(), 'src/ui/screens/MenuScreen.ts'), 'utf8');
    const build = menu.slice(menu.indexOf('private buildBench'));

    expect(build.slice(0, build.indexOf('}'))).toContain('this.resources.addFn(() => bench.stop())');
  });

  it('retunes it when the source switch moves', async () => {
    // Also read from the source: `retune` exists only for this call, and the
    // bench's own tests cannot see whether the screen ever makes it.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const menu = readFileSync(join(process.cwd(), 'src/ui/screens/MenuScreen.ts'), 'utf8');
    const apply = menu.slice(menu.indexOf('private applyRoomSense'));

    expect(apply.slice(0, apply.indexOf('\n  }'))).toContain('this.bench?.retune()');
  });
});
