import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADC_MIDPOINT,
  DEAD_BAND,
  MIDPOINT_MEMORY,
  READ_MICROS,
  READS,
  SAMPLES,
  SAMPLE_MICROS,
  WINDOW_MICROS,
} from './arduinoLoop';
import { WINDOW_SECONDS } from './boardReadings';

const SKETCH = readFileSync(
  join(process.cwd(), 'hardware', 'room-sense', 'room-sense.ino'),
  'utf8',
);

/** The one number a C definition holds, by its name. */
function defined(name: string): number {
  const match = SKETCH.match(new RegExp(`${name}\\s*=\\s*(\\d+)`));
  expect(match, `the sketch no longer defines ${name}`).not.toBeNull();
  return Number(match![1]);
}

/**
 * The sketch is the source of truth, and this is what keeps it that way.
 *
 * `arduinoLoop.ts` is a port, so it can drift from the board it was copied from
 * and nothing would say so: the tests would pass, the simulated board would
 * keep answering, and a real Uno plugged in afterwards would quietly disagree
 * with it — the worst arrangement, because the code that only runs when the
 * hardware arrives is the code nobody re-reads.
 *
 * So every number the two must share is read out of the .ino here and compared.
 * Change the sketch and this fails until the port follows, and the other way
 * round.
 */
describe('the port and the sketch', () => {
  it('summarise the same window, at the same pace', () => {
    expect(WINDOW_MICROS).toBe(defined('WINDOW_MICROS'));
    expect(SAMPLE_MICROS).toBe(defined('SAMPLE_MICROS'));
    // And that window is the one the judgement upstream assumes, which is a
    // third place the same figure has to agree.
    expect(WINDOW_MICROS / 1_000_000).toBe(WINDOW_SECONDS);
    expect(SAMPLES).toBe(WINDOW_MICROS / SAMPLE_MICROS);
    expect(READ_MICROS).toBe(defined('READ_MICROS'));
    expect(READS).toBe(2 * SAMPLES);
    // The crossings skip the odd readings, on both sides.
    expect(SKETCH).toContain('if (i & 1) continue;');
  });

  it('track the bias with the same weights, in the same fixed point', () => {
    // `midpoint = (midpoint * 1023 + (raw << 6)) / 1024` — the slow one, in the
    // loop. The sketch also has a fast version in `setup()` with 63/64, which
    // `settle()` mirrors.
    expect(SKETCH).toContain(`midpoint * ${MIDPOINT_MEMORY}`);
    expect(SKETCH).toMatch(/midpoint \* 1023 \+ \(\(long\)raw << 6\)\) \/ 1024/);
    expect(SKETCH).toMatch(/midpoint \* 63 \+ \(\(long\)analogRead\(MIC_PIN\) << 6\)\) \/ 64/);
    // Six bits of fraction, both sides.
    expect(SKETCH).toContain(`static long midpoint = ${ADC_MIDPOINT}L << 6`);
  });

  it('use the same dead band around the middle', () => {
    // Written as a comparison rather than a constant in C, so it is matched as
    // one. This is the number a quiet room depends on.
    expect(SKETCH).toContain(`deviation > ${DEAD_BAND} ? 1 : (deviation < -${DEAD_BAND} ? -1 : 0)`);
  });

  it('report the same four numbers, in the same order', () => {
    // `R level crossings peak edge`. The parser upstream reads them positionally, so
    // swapping two would be silent: the game would judge brightness by loudness.
    const printed = SKETCH.slice(SKETCH.indexOf("Serial.print('R')"));
    const order = [...printed.matchAll(/Serial\.printl?n?\((level|crossings|peak|edge)\)/g)].map(
      (match) => match[1],
    );
    expect(order).toEqual(['level', 'crossings', 'peak', 'edge']);
  });
});
