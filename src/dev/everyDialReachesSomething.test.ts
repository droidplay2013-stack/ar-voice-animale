import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * **Every row of the sizes panel has to move something.**
 *
 * Twelve rows, and in either letter quiz ten of them did nothing: the quiz owns
 * the same guide, dust and gem the drawing studio does, but `applyTuning` only
 * ever handed it the glow. A child spends longer in the quiz than anywhere
 * else, so that was the one mode where the sizes mattered most and the panel
 * worked least. «في قائمة الأحجام أغلبها لا يعمل.»
 *
 * Read from the source because the wiring is what rots: the panel's rows are a
 * literal, the consumers are methods on three different sessions, and nothing
 * in between would fail loudly if a key stopped being passed on. A dial that
 * silently stops working is indistinguishable from one that was never wired.
 */
const PANEL = readFileSync('src/dev/TuningPanel.ts', 'utf8');
const GAME = readFileSync('src/app/Game.ts', 'utf8');
const QUIZ = readFileSync('src/quiz/LetterQuizSession.ts', 'utf8');
const STUDIO = readFileSync('src/guide/DrawingSession.ts', 'utf8');

/** The keys the panel actually offers, read from its own list of rows. */
function panelKeys(): readonly string[] {
  return [...PANEL.matchAll(/\{ key: '(\w+)', label:/g)].map((hit) => hit[1] as string);
}

/** The keys a `setTuning` signature accepts. */
function tunable(source: string): readonly string[] {
  const start = source.indexOf('setTuning(tuning: {');
  if (start === -1) return [];
  const end = source.indexOf('}', start);
  return [...source.slice(start, end).matchAll(/(\w+)\?: number/g)].map((hit) => hit[1] as string);
}

describe('the sizes panel', () => {
  it('offers the twelve rows the game knows how to apply', () => {
    const keys = panelKeys();
    expect(keys.length).toBe(12);
    // The three that belong to objects only one mode has.
    expect(keys).toContain('animal');
    expect(keys).toContain('stage');
    expect(keys).toContain('partyGuide');
  });

  it('gives the letter quiz every key the drawing studio takes', () => {
    // The two sessions own the same three objects, so a key that reaches one
    // and not the other is an oversight rather than a decision.
    const studio = [...tunable(STUDIO)].sort();
    const quiz = [...tunable(QUIZ)].sort();

    expect(quiz, 'the quiz takes fewer dials than the studio').toEqual(studio);
    expect(quiz.length).toBeGreaterThanOrEqual(8);
  });

  it('hands the quiz the whole panel, not one dial of it', () => {
    // The regression this is really guarding: `setGemGlow(this.tuning.gemGlow)`
    // passed exactly one number and read as wired.
    expect(GAME).toMatch(/this\.english\?\.setTuning\(this\.tuning\)/);
  });

  it('applies a change the moment a slider moves', () => {
    // Not on the next frame, not when a model finishes loading. A dial that
    // waits is a dial that reads as broken.
    const handler = GAME.slice(
      GAME.indexOf("bus.on('dev:tuning-changed'"),
      GAME.indexOf("bus.on('dev:tuning-changed'") + 220,
    );
    expect(handler).toContain('this.applyTuning()');
  });

  it('leaves the quiz’s height and spread able to re-lay themselves', () => {
    // Both move things rather than resize them, so turning either has to redo
    // the layout — and at the width it was last given, or the pair jumps to a
    // default half-width nobody chose.
    expect(QUIZ).toMatch(/this\.lastHalfWidth = halfWidth;/);
    expect(QUIZ).toMatch(/if \(moved\) this\.layout\(this\.lastHalfWidth\);/);
  });
});
