import type { Logger } from '@/core/Logger';
import { chooseDemoSense } from '@/audio/chooseRoomSense';
import { MicLevel } from '@/audio/MicLevel';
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
  /** The trial: a button, a loudness bar, the four lamps, and the lines. */
  readonly element: HTMLElement;
  /**
   * The microphone's tick, on its own.
   *
   * A separate element because it belongs under a separate input. «المايكروفون
   * فقط نتاكد انه يعمل او لا» — so where the microphone is chosen there is one
   * button and one answer, and none of the trial's apparatus.
   */
  readonly check: HTMLElement;
  /** Lets the microphone go. Safe to call when it was never taken. */
  stop(): void;
  /**
   * Hands each snapshot on, so something else can show the same readings.
   *
   * The circuit drawing uses this: it must not open a second microphone of its
   * own — the two would fight for the device — and it must not invent numbers.
   * So it is shown exactly what the bench is already reading.
   */
  watch(sink: (monitor: BoardMonitor | undefined) => void): void;
}

export interface BoardBenchParts {
  /** How the board's ears are built. Injected only so the release can be proven. */
  readonly makeBoard?: (logger: Logger) => RoomSense;
  /** How the microphone is built, for the same reason. */
  readonly makeMicrophone?: (logger: Logger) => RoomSense;
}

/**
 * A test bench for the ears, on the start page.
 *
 * **Two buttons, and the switch is above rather than between them.** The three
 * inputs are chosen in the section overhead; what is here are the two questions
 * worth asking of whichever one is chosen, asked separately rather than through
 * one button that changes meaning:
 *
 *  - **تأكَّد من الميكروفون** — one press, one answer, and the device straight
 *    back. The microphone is not under test; it is what the whole program runs
 *    on, and the only question worth asking of it is whether it opens.
 *  - **جرّب اللوحة** — the full trial: the four effects lighting as the board
 *    decides them, and its serial lines on screen. Which board that is comes
 *    from the switch above, read at the moment of the press rather than held
 *    here, so an adult who changes the input and presses gets the input they
 *    just chose.
 *
 * **Neither of them reaches the child's game.** `chooseRoomSense` returns the
 * phone's microphone with nothing to read — the bench, the circuit drawing and
 * the chain are a demonstration, and the one round where a board was allowed to
 * decide the four effects cost a laptop its letter and a phone its effects.
 *
 * **Only one of them runs at a time**, because both want the same device.
 *
 * **It holds the microphone while it runs**, which is why it has to be stopped
 * rather than merely hidden: the speech recogniser wants the same device.
 */
export function createBoardBench(logger: Logger, parts: BoardBenchParts = {}): BoardBench {
  const makeBoard = parts.makeBoard ?? chooseDemoSense;
  const makeMicrophone = parts.makeMicrophone ?? ((log: Logger) => new MicLevel(log));

  const monitor = createBoardMonitor();
  const status = el('p', { className: 'bench__status', text: 'اضغط لتجربة اللوحة' });
  // Its own line, not the trial's: the two sit in different sections now, and a
  // tick that appeared under a trial nobody started would read as its result.
  const checkStatus = el('p', { className: 'bench__status', text: 'اضغط للتأكّد من الميكروفون' });

  const lamps = EFFECTS.map(({ label }) =>
    el('span', { className: 'bench__lamp', text: label }),
  );
  const lit = EFFECTS.map(() => 0);

  const meter = el('span', { className: 'bench__fill' });
  const meterBox = el('div', { className: 'bench__meter' }, [meter]);
  const lampBox = el('div', { className: 'bench__lamps' }, lamps);

  /**
   * The last strike's own numbers, written out.
   *
   * **A threshold nobody can see is a threshold nobody can correct.** Whether a
   * hit is called a clap or a snap comes down to how far its peak towered over
   * the room's, and the right place to draw that line depends on the room, the
   * microphone and the hands — none of which a synthesised waveform knows. So
   * the measurement is shown: clap once, snap once, and the two numbers are on
   * the screen to be compared with what was actually done in front of it.
   */
  const strikeLine = el('p', { className: 'bench__strike' });
  strikeLine.hidden = true;
  const hintLine = el('p', {
    className: 'bench__hint',
    text:
      'التصفيق من ٦٫٥ مرّات فأكثر، والفرقعة أقلّ من ذلك. ' +
      'والنفخ تذبذُبه بين ٠٫١٧ و١٫٥٠ — فوق ذلك يُحسب كلاماً.',
  });
  hintLine.hidden = true;
  let shownStrike: unknown;

  /**
   * The held sound's own numbers, written out the same way.
   *
   * **A blow that does not light its lamp has to be answerable.** The strike
   * line was added because a clap called a snap gave nobody a number to argue
   * with; a blow called nothing is the same complaint, and the answer is the
   * same. The crossing count and how far it wandered are the entire judgement,
   * so both are printed, live, while the sound is being made.
   */
  const sustainLine = el('p', { className: 'bench__strike' });
  sustainLine.hidden = true;

  const run = el('button', {
    className: 'bench__run',
    text: 'جرّب اللوحة',
    attrs: { type: 'button' },
  });
  const check = el('button', {
    className: 'bench__check',
    text: 'تأكَّد من الميكروفون',
    attrs: { type: 'button' },
  });

  let ears: RoomSense | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const sinks: ((snapshot: BoardMonitor | undefined) => void)[] = [];
  const tell = (snapshot: BoardMonitor | undefined): void => {
    for (const sink of sinks) sink(snapshot);
  };

  const refusal = (why: RoomSense['refusedBecause']): string =>
    why === 'denied'
      ? 'لم يُسمح باستخدام الميكروفون'
      : why === 'insecure'
        ? 'الصفحة تحتاج اتّصالاً آمناً (https)'
        : 'لا يوجد ميكروفون في هذا الجهاز';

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
    strikeLine.hidden = true;
    hintLine.hidden = true;
    sustainLine.hidden = true;
    shownStrike = undefined;
    meter.style.width = '0%';
    meterBox.hidden = true;
    lampBox.hidden = true;
    run.textContent = 'جرّب اللوحة';
    run.classList.remove('bench__run--on');
    status.textContent = 'اضغط لتجربة اللوحة';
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

    const sustain = ears.lastSustain;
    if (sustain) {
      const said =
        sustain.said === 'whistle'
          ? 'صفير'
          : sustain.said === 'blow'
            ? 'نفخ'
            : sustain.said === 'voice'
              ? 'صوت ممدود، ليس صفيراً'
              : sustain.said === 'talking'
                ? 'كلام'
                : 'نفخ — أكمِل قليلاً';
      sustainLine.textContent =
        `آخر صوت ممتدّ: ${Math.round(sustain.crossings)} ذبذبة، ` +
        `تذبذُب ${sustain.wander.toFixed(2)} — ${said}`;
      sustainLine.hidden = false;
    }

    const strike = ears.lastStrike;
    if (strike && strike !== shownStrike) {
      shownStrike = strike;
      const said =
        strike.said === 'clap' ? 'تصفيق' : strike.said === 'snap' ? 'فرقعة' : 'صوت طويل، ليس طرقة';
      // **«أعلى من الغرفة بـ ١٢٫٤ مرّة» meant nothing to anybody**, which is
      // fair: «الغرفة» was my own shorthand for the sound level just before the
      // strike, and a reader has no reason to guess that. The number is now
      // introduced as what it is — how many times louder — and the line it is
      // judged against is printed beside it, so the verdict can be checked
      // rather than taken on trust.
      strikeLine.textContent =
        `آخر صوت قويّ: أقوى من الصوت الذي قبله بـ ${strike.jump.toFixed(1)} مرّة — ${said}`;
      strikeLine.hidden = false;
    }

    const board = ears.monitor;
    if (board) monitor.show(board.label, board.lines, board.count);
    else monitor.clear();
    tell(board);
  };

  /**
   * Opens whichever ears were asked for, and refuses to hold two devices.
   *
   * The race guard is the part that matters: granting a microphone takes a few
   * hundred milliseconds on a phone, which is long enough to press the button
   * again — and this continuation used to resume against ears that `stop` had
   * already let go, reading a field off nothing. Worse than the throw: a device
   * opened after the bench was finished with it would be held with no way left
   * to release it.
   */
  const take = async (
    build: (logger: Logger) => RoomSense,
    line: HTMLElement,
  ): Promise<RoomSense | undefined> => {
    line.textContent = 'جارٍ فتح الميكروفون…';
    // Built here, in the click: a real board's port chooser is refused outside
    // a gesture, and the microphone prompt belongs to one too.
    const mine = build(logger);
    ears = mine;
    const open = await mine.start();

    if (ears !== mine) {
      mine.stop();
      mine.dispose();
      return undefined;
    }

    if (!open) {
      const why = mine.refusedBecause;
      line.textContent = refusal(why);
      mine.dispose();
      ears = undefined;
      return undefined;
    }
    return mine;
  };

  const start = async (): Promise<void> => {
    const mine = await take(makeBoard, status);
    if (!mine) return;

    // No monitor means no board behind the ears, and saying so is half of what
    // the bench is for.
    status.textContent = mine.monitor ? 'اللوحة تعمل الآن' : 'لا توجد لوحة هنا';
    meterBox.hidden = false;
    lampBox.hidden = false;
    hintLine.hidden = false;
    run.textContent = 'إيقاف';
    run.classList.add('bench__run--on');
    timer = setInterval(tick, REFRESH_MS);
  };

  /**
   * The microphone's whole test: can it be opened. One press, one answer, and
   * the device goes straight back — a tick that left the microphone held would
   * cost the next mode the recogniser, which is a steep price for a tick.
   */
  const askTheMicrophone = async (): Promise<void> => {
    const mine = await take(makeMicrophone, checkStatus);
    if (!mine) return;
    mine.stop();
    mine.dispose();
    ears = undefined;
    checkStatus.textContent = '✓ الميكروفون يعمل';
  };

  run.addEventListener('click', () => {
    if (ears || timer !== undefined) stop();
    else void start();
  });

  check.addEventListener('click', () => {
    // One device, so the trial stops first rather than both asking at once.
    if (ears || timer !== undefined) stop();
    void askTheMicrophone();
  });

  meterBox.hidden = true;
  lampBox.hidden = true;

  const element = el('div', { className: 'bench' }, [
    el('div', { className: 'bench__head' }, [run]),
    status,
    meterBox,
    lampBox,
    strikeLine,
    sustainLine,
    hintLine,
    monitor.element,
  ]);

  const checkPanel = el('div', { className: 'bench bench--check' }, [
    el('div', { className: 'bench__head' }, [check]),
    checkStatus,
  ]);

  return {
    element,
    check: checkPanel,
    stop,
    watch: (sink) => {
      sinks.push(sink);
    },
  };
}
