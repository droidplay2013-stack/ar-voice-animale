import type { Logger } from '@/core/Logger';
import { chooseRoomSense } from '@/audio/chooseRoomSense';
import { readRoomSenseSource } from '@/audio/roomSensePreference';
import type { BoardMonitor, RoomSense } from '@/audio/RoomSense';
import { createBoardMonitor } from './boardMonitor';
import { el } from './Screen';

/** How often the bench repaints, in ms. The same eight a second the AR panel uses. */
const REFRESH_MS = 125;

/** The four effects, in the order the bench shows them. */
const EFFECTS = [
  { key: 'clap', label: 'تصفيق' },
  { key: 'snap', label: 'فرقعة' },
  { key: 'whistle', label: 'صفير' },
  { key: 'blow', label: 'نفخ' },
] as const;

/** How long a momentary hit stays lit, in refreshes. A clap is one window long. */
const HOLD = 6;

export interface BoardBench {
  readonly element: HTMLElement;
  /** Lets the microphone go. Safe to call when it was never taken. */
  stop(): void;
  /**
   * Re-reads the chosen source and reshapes the bench for it. Called when the
   * switch above it changes, because the bench built for a board is not the
   * bench the phone's microphone needs.
   */
  retune(): void;
  /**
   * Hands each snapshot on, so something else can show the same readings.
   *
   * The circuit drawing uses this: it must not open a second microphone of its
   * own — the two would fight for the device — and it must not invent numbers.
   * So it is shown exactly what the bench is already reading.
   */
  watch(sink: (monitor: BoardMonitor | undefined) => void): void;
}

/**
 * A test bench for the ears, on the start page.
 *
 * **Why it is here and not only in AR.** The AR panel proves the board is
 * speaking, but only to somebody willing to start a camera session, point a
 * phone at a table and find a surface first. For showing that the simulated
 * board works at all — and that it is a *board* and not the phone's FFT — none
 * of that is relevant. So the same monitor runs here, on whatever source is
 * currently chosen.
 *
 * **It is two benches, not one.** A board — real or simulated — is the thing
 * under test: it gets the full trial, with the four effects lit as it decides
 * them and its serial lines on screen. The phone's microphone is not under
 * test; it is the device the whole program already depends on, and the only
 * question worth asking of it is whether it opens. So it gets one press and a
 * tick, and none of the lamps that would invite an adult to judge the FFT by
 * how brightly it blinks here.
 *
 * **It holds the microphone while it runs**, which is why it has to be stopped
 * rather than merely hidden: the speech recogniser wants the same device.
 */
export function createBoardBench(
  logger: Logger,
  /**
   * How the ears are built. Injected only so the release can be proven.
   *
   * Without a seam here, nothing could test the one property that matters: in a
   * test DOM every source refuses to open, so `stop()` would always be tidying
   * up ears that were never taken, and a `stop` that released nothing would
   * pass. That is exactly the bug that costs the next mode its microphone.
   */
  makeEars: (logger: Logger) => RoomSense = chooseRoomSense,
): BoardBench {
  const monitor = createBoardMonitor();
  const status = el('p', { className: 'bench__status', text: '' });

  const lamps = EFFECTS.map(({ label }) =>
    el('span', { className: 'bench__lamp', text: label }),
  );
  const lit = EFFECTS.map(() => 0);

  const meter = el('span', { className: 'bench__fill' });
  const meterBox = el('div', { className: 'bench__meter' }, [meter]);
  const lampBox = el('div', { className: 'bench__lamps' }, lamps);
  const run = el('button', {
    className: 'bench__run',
    text: '',
    attrs: { type: 'button' },
  });

  /** True while a board is chosen: the only case the full trial is about. */
  let testingABoard = true;

  let ears: RoomSense | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const sinks: ((monitor: BoardMonitor | undefined) => void)[] = [];
  const tell = (monitor: BoardMonitor | undefined): void => {
    for (const sink of sinks) sink(monitor);
  };

  const idleRun = (): string => (testingABoard ? 'جرّب المؤثّرات' : 'تأكَّد من الميكروفون');
  const idleStatus = (): string => (testingABoard ? 'اضغط للتجربة' : 'اضغط للتأكُّد');

  const refusal = (why: RoomSense['refusedBecause']): string =>
    why === 'denied'
      ? 'رُفض الميكروفون'
      : why === 'insecure'
        ? 'الصفحة ليست على https'
        : 'لا مصدر صوت هنا';

  const stop = (): void => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
    // `stop` and not `release`: the bench is finished with the device, not
    // handing it over for a question.
    ears?.stop();
    ears?.dispose();
    ears = undefined;
    monitor.clear();
    tell(undefined);
    for (const lamp of lamps) lamp.classList.remove('bench__lamp--on');
    meter.style.width = '0%';
    run.textContent = idleRun();
    run.classList.remove('bench__run--on');
    status.textContent = idleStatus();
  };

  const tick = (): void => {
    if (!ears) return;
    const sound = ears.read();
    const now = [sound.clap, sound.snap, sound.whistle > 0, sound.blow > 0];

    for (let i = 0; i < lamps.length; i++) {
      // A clap is one window long — about 20 ms — so a lamp that followed the
      // boolean exactly would flicker too briefly to see. It is held.
      if (now[i]) lit[i] = HOLD;
      else if (lit[i]! > 0) lit[i] = lit[i]! - 1;
      lamps[i]!.classList.toggle('bench__lamp--on', lit[i]! > 0);
    }

    meter.style.width = `${Math.round(Math.min(1, sound.level) * 100)}%`;

    const board = ears.monitor;
    if (board) monitor.show(board.label, board.lines, board.count);
    else monitor.clear();
    tell(board);
  };

  const start = async (): Promise<void> => {
    status.textContent = 'يفتح الميكروفون…';
    // Built here, in the click: a real board's port chooser is refused outside
    // a gesture, and the microphone prompt belongs to one too.
    const mine = makeEars(logger);
    ears = mine;
    const open = await mine.start();

    // **Stopped while it was opening.** Granting a microphone takes a few
    // hundred milliseconds on a phone, which is long enough to press the button
    // again — and this continuation used to resume against ears that `stop`
    // had already let go, reading a field off nothing. Worse than the throw: a
    // device opened after the bench was finished with it would be held with no
    // way left to release it.
    if (ears !== mine) {
      mine.stop();
      mine.dispose();
      return;
    }

    if (!open) {
      const why = mine.refusedBecause;
      status.textContent = refusal(why);
      mine.dispose();
      ears = undefined;
      return;
    }

    // No monitor means no board behind the ears, and saying so is half of what
    // the bench is for.
    status.textContent = mine.monitor ? 'اللوحة تُرسل الآن' : 'ميكروفون الجهاز — بلا لوحة';
    run.textContent = 'إيقاف';
    run.classList.add('bench__run--on');
    timer = setInterval(tick, REFRESH_MS);
  };

  /**
   * The phone's whole test: can it be opened. One press, one answer, and the
   * device goes straight back — a tick that left the microphone held would cost
   * the next mode the recogniser, which is a steep price for a tick.
   */
  const check = async (): Promise<void> => {
    status.textContent = 'يفتح الميكروفون…';
    const mine = makeEars(logger);
    ears = mine;
    const open = await mine.start();
    if (ears !== mine) {
      mine.stop();
      mine.dispose();
      return;
    }
    const why = mine.refusedBecause;
    mine.stop();
    mine.dispose();
    ears = undefined;
    status.textContent = open ? '✓ الميكروفون يعمل' : refusal(why);
  };

  run.addEventListener('click', () => {
    if (ears || timer !== undefined) stop();
    else if (testingABoard) void start();
    else void check();
  });

  const retune = (): void => {
    const wanted = readRoomSenseSource() !== 'phone';
    // Stop first and unconditionally: a trial running on the old source is
    // holding a device the new source is about to ask for.
    stop();
    testingABoard = wanted;
    meterBox.hidden = !wanted;
    lampBox.hidden = !wanted;
    monitor.clear();
    run.textContent = idleRun();
    status.textContent = idleStatus();
  };

  const element = el('div', { className: 'bench' }, [
    el('div', { className: 'bench__head' }, [run, status]),
    meterBox,
    lampBox,
    monitor.element,
  ]);

  retune();

  return {
    element,
    stop,
    retune,
    watch: (sink) => {
      sinks.push(sink);
    },
  };
}
