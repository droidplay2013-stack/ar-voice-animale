import { describe, expect, it } from 'vitest';
import { force, StrikeEar } from './strikes';

const LINES = { dull: 0.4, quiet: 0.004 };

/** An ear that has heard a quiet room, and a hand to strike beside it. */
function room() {
  const ear = new StrikeEar(LINES);
  const heard: string[] = [];
  const window = (peak: number, bright = 1): void => {
    const answer = ear.hear({ peak, level: peak / 4, edge: (peak / 4) * bright });
    if (answer) heard.push(answer);
  };
  const quiet = (windows: number): void => {
    for (let i = 0; i < windows; i++) window(0.01);
  };
  quiet(20);
  return { ear, heard, window, quiet };
}

/** Strikes of the given brightness, a quarter of a second apart, then silence. */
function run(...brights: number[]): string[] {
  const { heard, window, quiet } = room();
  for (const bright of brights) {
    window(0.5, bright);
    quiet(11);
  }
  quiet(40);
  return heard;
}

describe('one strike or two', () => {
  it('calls a single strike a clap, whether hands, fingers or a tongue made it', () => {
    expect(run(0.5)).toEqual(['clap']);
    expect(run(0.7)).toEqual(['clap']);
    expect(run(1.5)).toEqual(['clap']);
  });

  it('calls two strikes in quick succession a pair, whatever struck', () => {
    // An everyday click of the tongue measures 0.73 to 0.91, as dull as a clap:
    // «فرقعة اللسان لا تكتشف». Asking for brightness is what kept it out.
    expect(run(0.8, 0.73)).toEqual(['tongue']);
    expect(run(0.91, 0.89)).toEqual(['tongue']);
    expect(run(1.6, 1.6)).toEqual(['tongue']);
    // Palms, and palms with fingers: «تصفيقة مزدوجة باليد او باللسان».
    expect(run(0.5, 0.5)).toEqual(['tongue']);
    expect(run(0.5, 1.6)).toEqual(['tongue']);
  });

  it('gives slow palms just over half a second to come together again', () => {
    const { heard, window, quiet } = room();
    window(0.5, 0.5);
    quiet(26);
    window(0.5, 0.5);
    quiet(50);
    expect(heard).toEqual(['tongue']);
  });

  it('answers a run of clicks once', () => {
    expect(run(1.6, 1.6, 1.6, 1.6, 1.6)).toEqual(['tongue']);
  });

  it('does not join two clicks that are a second apart', () => {
    const { heard, window, quiet } = room();
    window(0.5, 1.6);
    quiet(50);
    window(0.5, 1.6);
    quiet(50);
    expect(heard).toEqual(['clap', 'clap']);
  });

  it('ignores a knock, which is all thump', () => {
    expect(run(0.2)).toEqual([]);
  });

  it('ignores what does not finish', () => {
    const { heard, window, quiet } = room();
    for (let i = 0; i < 12; i++) window(0.5, 0.7);
    quiet(40);
    expect(heard).toEqual([]);
  });

  it('ignores a syllable, which only doubles what came before it', () => {
    const { heard, window } = room();
    for (let i = 0; i < 60; i++) window(i % 6 === 0 ? 0.045 : 0.012, 0.7);
    expect(heard).toEqual([]);
  });

  it('still hears a pair from a board too old to send its brightness', () => {
    const ear = new StrikeEar(LINES);
    const heard: unknown[] = [];
    for (let i = 0; i < 60; i++) {
      const answer = ear.hear({ peak: i === 20 || i === 32 ? 0.5 : 0.01, level: 0.005, edge: undefined });
      if (answer) heard.push(answer);
    }
    expect(heard).toEqual(['tongue']);
  });

  it('measures how hard a strike landed on a scale the dial can use', () => {
    expect(force(6)).toBe(0);
    expect(force(120)).toBeCloseTo(1, 5);
    expect(force(27)).toBeCloseTo(0.5, 1);
    expect(force(0)).toBe(0);
  });
});
