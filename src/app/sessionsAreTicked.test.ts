import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every session `Game` holds must be driven every frame.
 *
 * **The party was not.** It was constructed, scaled, added to the scene, made
 * visible on placement and `start()`ed — and `PartySession.update` was called
 * from nowhere in the project. So the genie's fade never advanced and he stayed
 * invisible on his own dance floor, and the floor and the notes never saw a
 * beat. Reported as «المساعد لا يظهر والأضواء لا تتحرك مع الموسيقى».
 *
 * Nothing caught it because every individual piece was right: the session had
 * tests, `update` had tests, the wiring that builds it had tests. What was
 * missing was a call, and a call that does not exist belongs to no file.
 *
 * So this reads `Game.ts` as text, which is the only place the frame loop is.
 * The list is not written down here — it is derived from the fields, so adding
 * a session and forgetting to tick it fails rather than passes quietly.
 */
describe('every session Game holds gets a frame', () => {
  const source = readFileSync(join(process.cwd(), 'src', 'app', 'Game.ts'), 'utf8');

  /** The per-frame classes. `room` and `voice` are polled, not animated. */
  const ANIMATED = /^  private (\w+): (\w*(?:Session|Show))\s*\|\s*undefined;/gm;

  it('finds the sessions it means to be checking', () => {
    const found = [...source.matchAll(ANIMATED)].map((m) => m[1]);

    // If this drops to nothing the test below passes by vacuum, which is how
    // the first scanner in src/fx went wrong.
    expect(found.length).toBeGreaterThanOrEqual(3);
    expect(found).toContain('party');
  });

  it('ticks each of them', () => {
    const silent = [...source.matchAll(ANIMATED)]
      .map((m) => m[1] as string)
      .filter((name) => !source.includes(`this.${name}?.update(`));

    expect(silent).toEqual([]);
  });
});

/**
 * `config.guide.speech` is handed to `SpeechVoice` and read nowhere else.
 *
 * It gates the **device's** synthesiser, for lines a language model invented
 * and nobody recorded — it says so where it is declared, and it says
 * explicitly that it does not gate the recorded bank. `playIntro` used it a
 * second time to decide whether to pass a `speak` function at all, which
 * withheld the whole voice: the genie met the dog in silence while saying the
 * same five lines he says out loud in the quiz, all five of them recorded.
 *
 * Reported as «العب مع الكلب لا زال المساعد لا ينطق». One flag, one reader.
 */
describe('the synthesiser flag is applied once', () => {
  const source = readFileSync(join(process.cwd(), 'src', 'app', 'Game.ts'), 'utf8');

  it('reaches SpeechVoice and no other decision in Game', () => {
    const uses = source
      .split('\n')
      .map((line, i) => [i + 1, line] as const)
      .filter(([, line]) => line.includes('config.guide.speech') && !line.trimStart().startsWith('//'))
      .filter(([, line]) => !line.includes('*'));

    expect(uses.map(([, line]) => line.trim())).toEqual(['context.config.guide.speech,']);
  });
});
