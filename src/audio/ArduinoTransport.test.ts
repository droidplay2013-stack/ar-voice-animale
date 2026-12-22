import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { ArduinoTransport, type SampleSource } from './ArduinoTransport';
import { BoardRoomSense } from './BoardRoomSense';
import { ADC_MAX, ADC_MIDPOINT, SAMPLES } from './arduinoLoop';
import { BoardEar, parseReading } from './boardReadings';

/** A microphone that hands back whatever it is told to, at a rate it is told. */
class Tape implements SampleSource {
  readonly refusedBecause = undefined;
  released = 0;
  disposed = 0;
  private phase = 0;

  constructor(
    public readonly sampleRate: number | undefined = 48000,
    private readonly fill: (index: number, phase: number) => number = () => 0,
    private readonly opens = true,
  ) {}

  start(): Promise<boolean> {
    return Promise.resolve(this.opens);
  }

  rawWindow(count: number): Float32Array | undefined {
    if (!this.sampleRate) return undefined;
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) out[i] = this.fill(i, this.phase);
    this.phase += count;
    return out;
  }

  release(): void {
    this.released += 1;
  }

  dispose(): void {
    this.disposed += 1;
  }
}

/** A refusing microphone, which is an ordinary outcome and not a fault. */
class Deaf implements SampleSource {
  readonly sampleRate = undefined;
  readonly refusedBecause = 'denied' as const;
  start(): Promise<boolean> {
    return Promise.resolve(false);
  }
  rawWindow(): undefined {
    return undefined;
  }
  release(): void {}
  dispose(): void {}
}

const logger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** A tone, as a fill function, at the given rate. */
const singing =
  (hz: number, rate: number, amplitude = 0.35) =>
  (index: number, phase: number): number =>
    amplitude * Math.sin((2 * Math.PI * hz * (index + phase)) / rate);

describe('the board that is not there', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('turns a silent microphone into counts sitting on the ADC midpoint', async () => {
    // Quantisation is the ADC's own scale, and every threshold upstream is
    // written in it. Silence is 512, not 0.
    const tape = new Tape(48000);
    const board = new ArduinoTransport(logger(), tape);
    const lines: string[] = [];
    await board.open((line) => lines.push(line));
    vi.advanceTimersByTime(60);

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const reading = parseReading(line);
      expect(reading?.level).toBe(0);
      expect(reading?.zcr).toBe(0);
    }
    void board.close();
  });

  it('puts the module’s preamp in the path, not just in the file', async () => {
    // **The gap this closes.** `boardHearsTheFour.test.ts` drives the chain
    // with its own `TrimPot`, so it keeps passing if the transport stops using
    // one — and a transport without the preamp is the original bug back, with
    // every reading quantised to one significant figure.
    //
    // A quiet sine, a twentieth of full scale: straight onto the ADC that is an
    // RMS near eighteen counts, and through the preamp near a hundred and
    // forty. Nothing between those is ambiguous.
    const board = new ArduinoTransport(logger(), new Tape(48000, singing(1400, 48000, 0.05)));
    const lines: string[] = [];
    await board.open((line) => lines.push(line));
    vi.advanceTimersByTime(40);
    void board.close();

    const reading = parseReading(lines[0] ?? '');
    expect(reading).toBeDefined();
    expect(reading!.level).toBeGreaterThan(100);
  });

  it('keeps a microphone louder than the ADC inside the ADC', async () => {
    // Browser capture is normalised by the operating system, so a clap can
    // arrive well past full scale. An ADC does not wrap round and it does not
    // report what it cannot measure: every number stays inside the 10-bit range
    // the thresholds upstream are written in, whatever arrives.
    const heard = async (amplitude: number) => {
      const board = new ArduinoTransport(
        logger(),
        new Tape(48000, singing(1400, 48000, amplitude)),
      );
      const lines: string[] = [];
      await board.open((line) => lines.push(line));
      vi.advanceTimersByTime(40);
      void board.close();
      return parseReading(lines[0] ?? '');
    };

    const full = await heard(1);
    const tooLoud = await heard(4);

    for (const reading of [full, tooLoud]) {
      expect(reading).toBeDefined();
      expect(reading!.peak).toBeGreaterThan(0);
      expect(reading!.peak).toBeLessThanOrEqual(ADC_MAX);
      expect(reading!.level).toBeLessThanOrEqual(ADC_MAX);
    }
    // **The louder one squares off against the rails, and that is correct.**
    // This asserted the two came out *identical* for one commit, which is what
    // a pot that chases the signal does — and a pot that chases the signal
    // cannot hear a clap in a room with a fan in it, which is the bug that
    // sent me back here. A screwdriver-set gain clips instead: the peak sits on
    // the ceiling and the sound is louder than the board can say.
    // The rail, as the sketch measures it: `peak` is a distance from the
    // midpoint, so half the ADC's range is as far as it can go.
    expect(tooLoud!.peak).toBeGreaterThanOrEqual(511);
    expect(tooLoud!.level).toBeGreaterThan(full!.level);
    // What must not move is the pitch. A loud whistle read as a snap would be
    // the gain stage breaking the judgement it was added to rescue.
    expect(Math.abs(tooLoud!.zcr - full!.zcr)).toBeLessThanOrEqual(2);
    expect(ADC_MIDPOINT).toBe(512);
  });

  it('decimates to the board\u2019s own pace, whatever the microphone runs at', async () => {
    // 1.4 kHz is 56 crossings in 20 ms. It has to be 56 at 48 kHz and 56 at
    // 44.1 kHz, or the thresholds mean different things on different machines.
    for (const rate of [48000, 44100]) {
      const board = new ArduinoTransport(logger(), new Tape(rate, singing(1400, rate)));
      const lines: string[] = [];
      await board.open((line) => lines.push(line));
      vi.advanceTimersByTime(40);

      const zcr = parseReading(lines[0] ?? '')?.zcr ?? 0;
      expect(zcr, `at ${rate} Hz`).toBeGreaterThanOrEqual(52);
      expect(zcr, `at ${rate} Hz`).toBeLessThanOrEqual(60);
      void board.close();
    }
  });

  it('hears a whistle, end to end, with no hardware and no FFT', async () => {
    // **The decisive test.** Samples in at one end, a judged `RoomSound` out at
    // the other, through the same parser and the same `BoardEar` a real Uno
    // feeds. If this passes, the feature works on a machine with no board.
    const rate = 48000;
    const board = new ArduinoTransport(logger(), new Tape(rate, singing(1400, rate)));
    const ear = new BoardEar();
    let whistle = 0;

    await board.open((line) => {
      const reading = parseReading(line);
      if (reading) whistle = ear.hear(reading).whistle;
    });
    vi.advanceTimersByTime(600);

    expect(whistle).toBeGreaterThan(0);
    void board.close();
  });

  it('does not pretend to have opened when the microphone refused', async () => {
    const board = new ArduinoTransport(logger(), new Deaf());
    const lines: string[] = [];

    expect(await board.open((line) => lines.push(line))).toBe(false);
    vi.advanceTimersByTime(200);
    expect(lines).toHaveLength(0);
    expect(board.refusal).toBe('denied');
  });

  it('hands the microphone back when it is closed', async () => {
    // It shares the device with speech recognition, so holding it after the
    // mode is over costs the next spoken answer.
    const tape = new Tape(48000);
    const board = new ArduinoTransport(logger(), tape);
    await board.open(() => {});
    await board.close();

    vi.advanceTimersByTime(200);
    expect(tape.released).toBeGreaterThan(0);
  });

  it('gives the microphone back for a question, and takes it again after', async () => {
    // **The bug this feature would otherwise have introduced.** The quiz takes
    // turns with the speech recogniser for one device, and `BoardRoomSense`
    // rightly does nothing on `release` for a board at the end of a cable —
    // there is nothing to hand over. This board holds the phone's microphone,
    // so an empty handover costs every spoken answer on Android, silently, for
    // as long as the mode runs.
    const tape = new Tape(48000);
    const sense = new BoardRoomSense(logger(), new ArduinoTransport(logger(), tape));

    expect(await sense.start()).toBe(true);
    // Counted as a delta: opening resets the transport first, which is a
    // harmless release of nothing held.
    const before = tape.released;
    sense.release();
    expect(tape.released).toBe(before + 1);
    // And it must be able to take it back, which means it has to know it let go.
    expect(sense.isOpen).toBe(false);
    expect(await sense.start()).toBe(true);
    expect(sense.isOpen).toBe(true);
    sense.stop();
  });

  it('stops reading the room while the microphone is away', async () => {
    const tape = new Tape(48000, singing(1400, 48000));
    const board = new ArduinoTransport(logger(), tape);
    const lines: string[] = [];
    await board.open((line) => lines.push(line));
    vi.advanceTimersByTime(60);
    const heard = lines.length;
    expect(heard).toBeGreaterThan(0);

    board.release();
    vi.advanceTimersByTime(200);
    expect(lines.length, 'it kept reading a microphone it had given up').toBe(heard);
  });

  it('asks the microphone for exactly one window of 20 ms', async () => {
    const asked: number[] = [];
    const tape = new Tape(48000);
    const watched: SampleSource = {
      ...tape,
      sampleRate: 48000,
      start: () => Promise.resolve(true),
      rawWindow: (count: number) => {
        asked.push(count);
        return new Float32Array(count);
      },
      release: () => {},
      dispose: () => {},
      refusedBecause: undefined,
    };
    const board = new ArduinoTransport(logger(), watched);
    await board.open(() => {});
    vi.advanceTimersByTime(40);

    expect(asked.length).toBeGreaterThan(0);
    // 20 ms at 48 kHz. Not `fftSize`, which is longer than a window.
    for (const count of asked) expect(count).toBe(960);
    // And it decimates that to the board's 200 regardless.
    expect(SAMPLES).toBe(200);
    void board.close();
  });
});
