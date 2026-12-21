import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * That the two facts about hearing are declared as facts, at the one place
 * that owns the bus.
 *
 * **Read from the source, because the wiring is the bug.** Every test of the
 * screens calls `remember` itself before mounting — it has to, to reproduce the
 * order `App` creates — so all of them would go on passing with the line in
 * `App` deleted, and the chip would vanish from the phone again with nothing
 * red. The three-line distance between «the bus can remember» and «the bus is
 * told to» is exactly where this went wrong the first time.
 */
const APP = readFileSync(join(process.cwd(), 'src', 'app', 'App.ts'), 'utf8');
const GAME = readFileSync(join(process.cwd(), 'src', 'app', 'Game.ts'), 'utf8');

describe('what the game says about hearing is a standing fact', () => {
  it('is remembered for the screen that has not been built yet', () => {
    // `startAR` says whether the game can hear and whether it is listening;
    // `state:changed`, which mounts the screen that shows it, comes after. On
    // the browser's recogniser nothing opens the ears but the chip, so there is
    // no second announcement to catch — the first one is the only one.
    expect(APP).toMatch(
      /remember\(\s*'voice:listening-changed',\s*'voice:availability',\s*'guide:phase',?\s*\)/,
    );
  });

  it('stops standing when the mode that asserted it closes', () => {
    // The fact was about that mode's recogniser, which has just been disposed.
    expect(GAME).toMatch(
      /forget\(\s*'voice:listening-changed',\s*'voice:availability',\s*'guide:phase',?\s*\)/,
    );
  });

  it('gives the English lesson a language the phone is likely to have', () => {
    // **Read from the source for the same reason as the two above.** The
    // recogniser's own tests pass `fallbackLocale` in by hand, so every one of
    // them goes on passing with this argument deleted — and the English quiz
    // goes back to dying on the press that opened it, which is what «اضغط
    // لاتكلم فتختفي دون ان تميز كلامي او تكتبه» looked like from the phone.
    //
    // The Arabic lesson asks for nothing, because it is already in the
    // language the phone is set up in.
    expect(GAME).toMatch(
      /this\.content === 'arabic' \? undefined : this\.context\.config\.voice\.locale/,
    );
  });
});
