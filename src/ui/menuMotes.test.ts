import { describe, expect, it } from 'vitest';
import { MENU_MOTES } from './menuMotes';
import { ARABIC_LETTERS } from '@/config/arabic';
import { ENGLISH_LETTERS } from '@/config/english';
import { drawablesOfKind } from '@/config/drawables';

describe('the field drifting behind the start page', () => {
  it('carries Arabic, English and the shapes the game can draw', () => {
    // **«اجعل الحروف العائمة اكثر كثافة عربي وانجليزي واشكال كما في اللعبة».**
    const kinds = new Set(MENU_MOTES.map((mote) => mote.kind));
    expect(kinds).toEqual(new Set(['arabic', 'english', 'shape', 'dust']));
  });

  it('shows nothing the game cannot actually teach or draw', () => {
    // A child who recognises ب from the quiz should see that ب, and nothing
    // should drift past that the studio cannot draw if it were asked.
    const arabic = new Set(ARABIC_LETTERS.map((entry) => entry.letter));
    const english = new Set(ENGLISH_LETTERS.map((entry) => entry.letter));
    const shapes = new Set(drawablesOfKind('shape').map((entry) => entry.glyph));

    for (const mote of MENU_MOTES) {
      if (mote.kind === 'dust') {
        expect(mote.glyph).toBeUndefined();
        continue;
      }
      const table = mote.kind === 'arabic' ? arabic : mote.kind === 'english' ? english : shapes;
      expect(table.has(mote.glyph as string), `${mote.glyph} is in no table the game owns`).toBe(
        true,
      );
    }
  });

  it('is dense, and still mostly characters rather than dust', () => {
    expect(MENU_MOTES.length).toBeGreaterThanOrEqual(30);
    const dust = MENU_MOTES.filter((mote) => mote.kind === 'dust').length;
    // Characters alone would be an alphabet chart floating behind the page;
    // dust is what the project is about before it is asked to be anything.
    expect(dust).toBeGreaterThan(0);
    expect(dust / MENU_MOTES.length).toBeLessThan(0.35);
  });

  it('spreads them across the page instead of bunching them', () => {
    // A random placement put three letters in the right-hand third on the
    // first reload, and a page that is sometimes lopsided is worse than one
    // that never is.
    const thirds = [0, 0, 0];
    for (const mote of MENU_MOTES) {
      expect(mote.left).toBeGreaterThan(0);
      expect(mote.left).toBeLessThan(100);
      const third = Math.min(2, Math.floor(mote.left / 33.34));
      thirds[third] = (thirds[third] ?? 0) + 1;
    }
    for (const count of thirds) expect(count).toBeGreaterThanOrEqual(MENU_MOTES.length / 5);
  });

  it('gives the field two speeds, and never a speck too slow to notice', () => {
    const paces = MENU_MOTES.map((mote) => mote.seconds);
    for (const seconds of paces) expect(seconds).toBeLessThan(25);
    // Some that cross while you are reading a line, and the slow ones behind
    // them. One pace is a conveyor belt however many specks are on it.
    expect(paces.filter((seconds) => seconds <= 14).length).toBeGreaterThanOrEqual(5);
    expect(paces.filter((seconds) => seconds >= 19).length).toBeGreaterThanOrEqual(5);
  });

  it('starts them at different moments, so they are not a rising row', () => {
    const delays = new Set(MENU_MOTES.map((mote) => mote.delay));
    expect(delays.size).toBeGreaterThanOrEqual(MENU_MOTES.length - 2);
  });

  it('keeps the shapes quieter than the letters', () => {
    // An emoji is a full-colour picture; at a letter's size it stops being
    // background and starts competing with the buttons.
    const shapes = MENU_MOTES.filter((mote) => mote.kind === 'shape');
    const letters = MENU_MOTES.filter((mote) => mote.kind === 'arabic' || mote.kind === 'english');
    expect(shapes.length).toBeGreaterThan(0);
    expect(Math.max(...shapes.map((mote) => mote.size))).toBeLessThan(
      Math.min(...letters.map((mote) => mote.size)),
    );
  });
});
