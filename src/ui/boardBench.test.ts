import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBoardBench } from './boardBench';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import type { RoomSense } from '@/audio/RoomSense';

const logger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

const run = (bench: { element: HTMLElement }): HTMLButtonElement =>
  bench.element.querySelector('.bench__run') as HTMLButtonElement;
const check = (bench: { check: HTMLElement }): HTMLButtonElement =>
  bench.check.querySelector('.bench__check') as HTMLButtonElement;
const status = (bench: { element: HTMLElement }): string =>
  (bench.element.querySelector('.bench__status') as HTMLElement).textContent ?? '';
/** The tick's own line. It sits under a different input, so it is a different line. */
const ticked = (bench: { check: HTMLElement }): string =>
  (bench.check.querySelector('.bench__status') as HTMLElement).textContent ?? '';
const lamps = (bench: { element: HTMLElement }): HTMLElement[] =>
  [...bench.element.querySelectorAll('.bench__lamp')] as HTMLElement[];

/** A stand-in for ears that really open, which no test DOM provides. */
const standIn = (over: Partial<RoomSense> & { monitor?: RoomSense['monitor'] } = {}) => ({
  isOpen: true,
  refusedBecause: undefined,
  monitor: undefined,
  stopped: 0,
  disposed: 0,
  start: () => Promise.resolve(true),
  read: () => ({ level: 0, clap: false, tongue: false, blow: 0, whistle: 0 }),
  release: () => {},
  stop(this: { stopped: number }): void {
    this.stopped += 1;
  },
  dispose(this: { disposed: number }): void {
    this.disposed += 1;
  },
  ...over,
});

/**
 * The bench on the start page.
 *
 * Its job is to let somebody check, without starting a camera session, that the
 * board works and that the microphone opens — **two separate questions, with no
 * switch between them.** A switch here would look like the thing that decides
 * what the game listens to, and that arrangement is exactly what cost a laptop
 * its letter and a phone its effects. The game hears the microphone, always.
 *
 * The tests hold what makes it honest: it must not hold the microphone after it
 * is finished, it must not claim a source it could not open, and the two
 * buttons must never hold the device at the same time.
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

  it('asks the two questions in two panels, each with its own answer', () => {
    // They sit under two different inputs on the start page now — «المايكروفون
    // فقط نتاكد انه يعمل او لا» — so a tick must not be able to appear under a
    // trial nobody started, nor a trial's refusal under the tick.
    const bench = createBoardBench(logger());

    expect(run(bench).textContent).toBe('جرّب اللوحة');
    expect(check(bench).textContent).toBe('تأكَّد من الميكروفون');
    expect(bench.element.contains(check(bench))).toBe(false);
    expect(bench.check.contains(run(bench))).toBe(false);
    // No radiogroup, no data-source: nothing here that looks like a setting.
    expect(bench.element.querySelector('[role="radiogroup"]')).toBeNull();
    expect(bench.element.querySelector('[data-source]')).toBeNull();
    bench.stop();
  });

  it('offers the four effects by name, before anything is running', () => {
    const bench = createBoardBench(logger());

    expect(lamps(bench).map((lamp) => lamp.textContent)).toEqual([
      'تصفيق',
      'فرقعة اللسان',
      'صفير',
      'نفخ',
    ]);
    // Out of sight until a board is actually sending, so they cannot be read
    // as four things the game is doing.
    expect((bench.element.querySelector('.bench__lamps') as HTMLElement).hidden).toBe(true);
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
    const bench = createBoardBench(logger());

    run(bench).click();
    await vi.runOnlyPendingTimersAsync();
    await Promise.resolve();

    expect(status(bench)).not.toBe('اللوحة تعمل الآن');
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
    const bench = createBoardBench(logger());

    run(bench).click();
    bench.stop();

    expect(run(bench).classList.contains('bench__run--on')).toBe(false);
    expect(status(bench)).toBe('اضغط لتجربة اللوحة');
    expect((bench.element.querySelector('.board') as HTMLElement).hasAttribute('hidden')).toBe(
      true,
    );
  });

  it('lets the microphone go when it is stopped, having taken it', async () => {
    // **The decisive one.** In a test DOM every real source refuses to open, so
    // every other test here would pass a `stop()` that released nothing — and
    // that is precisely the bug which leaves the next mode deaf. So the ears
    // are stood in for, opened for real, and asked whether they were let go.
    const ears = standIn({
      monitor: { label: 'لوحة اختبار', lines: ['R 8 3 14'], count: 1 },
    });
    const bench = createBoardBench(logger(), {
      makeBoard: () => ears as unknown as RoomSense,
    });

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(status(bench)).toBe('اللوحة تعمل الآن');

    bench.stop();
    expect(ears.stopped).toBeGreaterThan(0);
    expect(ears.disposed).toBeGreaterThan(0);
  });

  it('writes out what the last strike measured, and what it was called', async () => {
    // **The reason this is on screen at all.** Which side of that line a hit
    // falls on depends on the room, the microphone and the hands, and a
    // synthesised waveform knows none of the three. Shown, it can be checked
    // against what was actually done in front of it: clap once, read the
    // number, snap once, read it again.
    const ears = standIn({
      monitor: { label: 'أردوينو محاكى', lines: ['R 150 18 900'], count: 9 },
      read: () => ({ level: 0.6, clap: true, tongue: false, blow: 0, whistle: 0 }),
      lastStrike: { jump: 12.4, peak: 900, ringing: 0, bright: 0.7, was: 'clap' },
    });
    const bench = createBoardBench(logger(), {
      makeBoard: () => ears as unknown as RoomSense,
    });

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(200);

    const line = bench.element.querySelector('.bench__strike') as HTMLElement;
    expect(line.hasAttribute('hidden')).toBe(false);
    expect(line.textContent).toContain('12.4');
    expect(line.textContent).toContain('تصفيق');
    // And the line it was judged against, printed beside it — a number with no
    // threshold next to it cannot be checked by the person reading it.
    const hint = bench.element.querySelector('.bench__hint') as HTMLElement;
    expect(hint.hasAttribute('hidden')).toBe(false);
    expect(hint.textContent).toContain('طرقتان سريعتان');
    bench.stop();
    // And it goes away with the trial, rather than hanging about as a fact
    // about a board that is no longer running.
    expect(line.hasAttribute('hidden')).toBe(true);
  });

  it('writes out the numbers the blow is judged on', async () => {
    // **The same complaint as the clap line, made by a blow.** «انا انفخ فلا
    // يعلم على النفخ» had no number behind it: the crossing count and how far
    // it wandered are the whole of that judgement and neither was on screen,
    // so a blow that was not heard gave nobody anything to go on. Both are
    // printed now, live, while the breath is still being made.
    const ears = standIn({
      monitor: { label: 'أردوينو محاكى', lines: ['R 180 21 240'], count: 31 },
      read: () => ({ level: 0.5, clap: false, tongue: false, blow: 0.5, whistle: 0 }),
      lastSustain: { crossings: 21.4, wander: 0.93, said: 'blow' },
    });
    const bench = createBoardBench(logger(), {
      makeBoard: () => ears as unknown as RoomSense,
    });

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(200);

    const lines = [...bench.element.querySelectorAll('.bench__strike')] as HTMLElement[];
    const shown = lines.find((line) => !line.hasAttribute('hidden'));
    expect(shown?.textContent).toContain('21');
    expect(shown?.textContent).toContain('0.93');
    expect(shown?.textContent).toContain('نفخ');
    // And the range it is judged against, beside it, for the same reason the
    // clap's threshold is beside its number.
    const hint = bench.element.querySelector('.bench__hint') as HTMLElement;
    expect(hint.textContent).toContain('١٫٥٠');
    bench.stop();
    expect(shown?.hasAttribute('hidden')).toBe(true);
  });

  it('shows the board\u2019s own lines once it is running', async () => {
    const ears = standIn({
      monitor: { label: 'أردوينو محاكى', lines: ['R 400 56 520'], count: 42 },
      read: () => ({ level: 0.5, clap: false, tongue: false, blow: 0, whistle: 0.8 }),
    });
    const bench = createBoardBench(logger(), {
      makeBoard: () => ears as unknown as RoomSense,
    });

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

  it('says so rather than pretending when there is no board behind the ears', async () => {
    // Half of what the bench is for. A monitor is what a board has; without one
    // there is nothing being demonstrated and the status must not imply there
    // is.
    const ears = standIn();
    const bench = createBoardBench(logger(), {
      makeBoard: () => ears as unknown as RoomSense,
    });

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(status(bench)).toBe('لا توجد لوحة هنا');
    bench.stop();
  });

  it('does not hold a microphone granted after it was stopped', async () => {
    // Granting takes a few hundred ms on a phone — long enough to press the
    // button twice. The device must not be left open with the bench already
    // finished with it and no handle left to close it.
    let settle: (ok: boolean) => void = () => {};
    const ears = standIn({ start: () => new Promise<boolean>((resolve) => (settle = resolve)) });
    const bench = createBoardBench(logger(), {
      makeBoard: () => ears as unknown as RoomSense,
    });

    run(bench).click();
    bench.stop();
    // ...and only now does the browser hand the microphone over.
    settle(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(ears.disposed).toBeGreaterThan(0);
    expect(status(bench)).toBe('اضغط لتجربة اللوحة');
  });

  it('checks the microphone with a tick, and hands it straight back', async () => {
    // «المايكروفون فقط عليه صح انه يعمل». A tick that left the microphone held
    // would cost the next mode the recogniser, which is a steep price for a
    // tick.
    const ears = standIn();
    const bench = createBoardBench(logger(), {
      makeMicrophone: () => ears as unknown as RoomSense,
    });

    check(bench).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(ticked(bench)).toBe('✓ الميكروفون يعمل');
    // And the trial's line is untouched: it was never started.
    expect(status(bench)).toBe('اضغط لتجربة اللوحة');
    expect(ears.stopped).toBeGreaterThan(0);
    expect(ears.disposed).toBeGreaterThan(0);
    // And no lamps: the microphone is not what is being judged here.
    expect((bench.element.querySelector('.bench__lamps') as HTMLElement).hidden).toBe(true);
    bench.stop();
  });

  it('does not claim the microphone works when it refused', async () => {
    const ears = standIn({
      isOpen: false,
      refusedBecause: 'denied',
      start: () => Promise.resolve(false),
    });
    const bench = createBoardBench(logger(), {
      makeMicrophone: () => ears as unknown as RoomSense,
    });

    check(bench).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(ticked(bench)).toBe('لم يُسمح باستخدام الميكروفون');
    bench.stop();
  });

  it('never lets the two buttons hold the device at once', async () => {
    // One microphone. Checking it while the board trial is running would ask
    // Android for a device it has already given away, and the trial would die
    // without saying why.
    const board = standIn({
      monitor: { label: 'أردوينو محاكى', lines: ['R 400 56 520'], count: 3 },
    });
    const microphone = standIn();
    const bench = createBoardBench(logger(), {
      makeBoard: () => board as unknown as RoomSense,
      makeMicrophone: () => microphone as unknown as RoomSense,
    });

    run(bench).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(status(bench)).toBe('اللوحة تعمل الآن');

    check(bench).click();
    await Promise.resolve();
    await Promise.resolve();

    // The trial let go before the check asked.
    expect(board.stopped).toBeGreaterThan(0);
    expect(board.disposed).toBeGreaterThan(0);
    expect(ticked(bench)).toBe('✓ الميكروفون يعمل');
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
    const build = menu.slice(menu.indexOf('private buildSource'));

    // Up to the next method, so the whole of `buildSource` is in scope: the
    // bench is built in the middle of it now, beside the input it belongs to.
    const body = build.slice(0, build.indexOf('\n  private ', 1));

    expect(body).toContain('this.resources.addFn(() => bench.stop())');
  });
});
