import { describe, expect, it } from 'vitest';
import {
  ADC_MIDPOINT,
  ArduinoLoop,
  DEAD_BAND,
  READS,
  READ_MICROS,
} from './arduinoLoop';
import { BoardEar, parseReading } from './boardReadings';

/** Seconds per sample, at the board's pace. */
const DT = READ_MICROS / 1_000_000;

/** A window of ADC counts holding one tone, optionally off-centre. */
function tone(hz: number, amplitude: number, bias = ADC_MIDPOINT, count = READS): number[] {
  const counts: number[] = [];
  for (let i = 0; i < count; i++) {
    counts.push(Math.round(bias + amplitude * Math.sin(2 * Math.PI * hz * i * DT)));
  }
  return counts;
}

/** A quiet room: a couple of counts of noise, no more. */
function quiet(bias = ADC_MIDPOINT, count = READS): number[] {
  const counts: number[] = [];
  for (let i = 0; i < count; i++) counts.push(bias + ((i % 3) - 1));
  return counts;
}

const parse = (line: string) => {
  const reading = parseReading(line);
  expect(reading, `the board emitted a line nothing can read: ${line}`).toBeDefined();
  return reading!;
};

/**
 * The board's own arithmetic, running where there is no board.
 *
 * Every number here is checked against what the physics says it should be, not
 * against what the port happens to produce: a 20 ms window of a tone at `f`
 * crosses its own midpoint `f / 25` times, whatever the sampling rate, and that
 * is a fact about the tone rather than about this file.
 */
describe('the sketch loop, ported', () => {
  it('reports a quiet room as quiet, and not as the brightest thing in it', () => {
    // The dead band is the whole reason this passes. Without it the noise floor
    // crosses on nearly every sample and silence reports more crossings than a
    // snap does — which the game reads as a snap, continuously.
    const board = new ArduinoLoop();
    const { level, zcr, peak } = parse(board.window(quiet()));

    expect(level).toBeLessThanOrEqual(DEAD_BAND);
    expect(zcr).toBe(0);
    expect(peak).toBeLessThanOrEqual(DEAD_BAND);
  });

  it('counts a whistle at the rate the tone actually crosses', () => {
    // 1.4 kHz over 20 ms is 28 cycles, and a cycle crosses twice.
    const board = new ArduinoLoop();
    const { zcr, level } = parse(board.window(tone(1400, 180)));

    expect(zcr).toBeGreaterThanOrEqual(54);
    expect(zcr).toBeLessThanOrEqual(58);
    // RMS of a sine is its amplitude over root two.
    expect(level).toBeGreaterThan(110);
    expect(level).toBeLessThan(135);
  });

  it('counts a 2.6 kHz crack at nearly twice as many crossings as a whistle', () => {
    // 2.6 kHz is 52 cycles, so 104 crossings.
    const board = new ArduinoLoop();
    const { zcr } = parse(board.window(tone(2600, 180)));

    expect(zcr).toBeGreaterThanOrEqual(102);
    expect(zcr).toBeLessThanOrEqual(106);
  });

  it('measures how bright a sound is, thump to click', () => {
    // The step from one reading to the next, over the reading: for a sine at
    // `f` that is 2 sin(pi f / 20000), whatever its loudness.
    const board = new ArduinoLoop();
    for (const hz of [500, 1700, 5000]) {
      const { edge, level } = parse(board.window(tone(hz, 300)));
      expect(edge! / level, `${hz} Hz`).toBeCloseTo(2 * Math.sin((Math.PI * hz) / 20000), 1);
    }
  });

  it('gives a brief crack a peak that towers over its own RMS', () => {
    // 2 ms of sound in
    // a 20 ms window. A syllable fills the window and sits near 1.5.
    const board = new ArduinoLoop();
    const counts = quiet();
    const crack = tone(2600, 430, ADC_MIDPOINT, 40);
    for (let i = 0; i < crack.length; i++) counts[i] = crack[i]!;

    const { level, peak } = parse(board.window(counts));
    expect(peak / Math.max(1, level)).toBeGreaterThanOrEqual(3);
  });

  it('finds a bias that is not 512, once it has settled on one', () => {
    // **The decisive test for the fixed-point midpoint.** The module is AC
    // coupled around a bias that drifts with temperature and with the pot, and
    // is never exactly half the supply.
    const settled = new ArduinoLoop();
    settled.settle(quiet(700, 2000));
    expect(parse(settled.window(tone(1400, 180, 700))).zcr).toBeGreaterThanOrEqual(54);

    // And a board that has not settled is not merely less accurate about it: a
    // midpoint still sitting near 512 is below the trough of a tone centred on
    // 700, so only the troughs cross and the count halves. A 1.4 kHz whistle
    // then reports as a 700 Hz one — a different sound, not a worse reading of
    // the same one. This is why `settle` exists rather than being tidiness.
    const fresh = new ArduinoLoop();
    const blind = parse(fresh.window(tone(1400, 180, 700))).zcr;
    expect(blind).toBeGreaterThanOrEqual(26);
    expect(blind).toBeLessThanOrEqual(30);
  });

  it('keeps the bias between windows, as a board does', () => {
    const board = new ArduinoLoop();
    board.settle(quiet(700, 2000));
    board.window(quiet(700));
    // Second window, same bias, no further settling: still found.
    expect(parse(board.window(tone(1400, 180, 700))).zcr).toBeGreaterThanOrEqual(54);
  });

  it('drives a whistle all the way through to the game', () => {
    // End to end with no hardware and no FFT: counts in, `RoomSound` out. This
    // is the arrangement the whole feature rests on, so it is held here as well
    // as in the transport's own test.
    const board = new ArduinoLoop();
    const ear = new BoardEar();
    board.settle(quiet(ADC_MIDPOINT, 2000));

    let heard = 0;
    for (let window = 0; window < 20; window++) {
      heard = ear.hear(parse(board.window(tone(1400, 180)))).whistle;
    }

    expect(heard).toBeGreaterThan(0);
  });
});
