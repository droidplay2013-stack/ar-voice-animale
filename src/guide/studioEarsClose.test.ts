import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * That the studio's ears close the moment it is not the child's turn to ask.
 *
 * **Nothing ever opened them outside `waiting` — and that was not enough.** A
 * session already running when the request landed kept running straight through
 * the drawing and the playing after it, so a clap, a shout or a cheer at the
 * finished letter arrived as speech and the genie answered a request nobody had
 * made. Reported as «ثم لا يستمع للكلام»: once the shape is on the table the
 * child's voice is a toy, not an instruction.
 *
 * Read from the source because the path needs a live recogniser and a WebGL
 * context to reach, and neither exists here — the thing worth guarding is that
 * the `else` is present at all, since its absence is silent.
 */
describe('the studio\u2019s ears', () => {
  const game = readFileSync(join(process.cwd(), 'src', 'app', 'Game.ts'), 'utf8');

  it('are closed on every phase that is not the child\u2019s turn', () => {
    const open = game.indexOf("if (phase === 'waiting') this.listenInStudio();");
    expect(open, 'the studio no longer opens its ears on `waiting`').toBeGreaterThan(-1);

    // The close must be the other arm of that same decision, not a separate
    // check somewhere below that a later edit could leave behind.
    const after = game.slice(open, open + 700);
    expect(after).toMatch(/else this\.studioEars\?\.stop\(\);/);
  });
});
