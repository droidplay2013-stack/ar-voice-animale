import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * That the recorder still runs at all.
 *
 * **The fault this exists for.** `bake-voice.mjs` reads the line banks straight
 * out of `src/config`, under plain node rather than Vite — so an ordinary,
 * correct edit to a source file can break it: an extensionless import, a `@/`
 * alias, an enum. It broke exactly that way and nobody found out for weeks,
 * because the only thing that runs the recorder is a person who wants a new
 * clip, and by then the edit is long past and the breakage looks like the new
 * work.
 *
 * `VoiceClips.test.ts` cannot catch it. It reads the same banks through Vite,
 * which resolves all three happily. The only honest check is to run the script
 * the way a person would, which is what this does — with `--list`, so it reads
 * every bank, prints what it would record and buys nothing.
 */
describe('the voice recorder', () => {
  it('still loads every line bank under plain node', () => {
    // Fails the test rather than the suite: a non-zero exit throws, and the
    // stderr is the actual resolution error, which is the thing worth reading.
    const printed = execFileSync(
      process.execPath,
      [
        '--experimental-transform-types',
        '--import',
        './tools/ts-resolve.mjs',
        'tools/bake-voice.mjs',
        '--list',
      ],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );

    // Not merely «it exited 0»: an empty bank would do that too, and an empty
    // bank is the shape this failure takes if a config file ever exports
    // nothing.
    const [summary] = printed.split('\n');
    const count = Number(summary?.match(/^(\d+) lines/)?.[1] ?? 0);
    expect(count, `the recorder listed no lines at all:\n${summary}`).toBeGreaterThan(100);
  }, 60_000);
});
