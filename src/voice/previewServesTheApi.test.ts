import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * That `npm run preview` serves `/api` as well as `npm run dev` does.
 *
 * **A rehearsal that drops the risky parts is worse than none, because it
 * passes.** `vite preview` serves the production bundle — the thing that
 * actually ships — and it is what you point a phone at over the LAN before
 * putting the game on a host. With `configureServer` alone it served that
 * bundle with no `/api` at all: the genie fell back to scripted lines and the
 * game kept Android's ears, both silently, both exactly the way a misconfigured
 * deployment fails. So the rehearsal looked fine and told you nothing.
 *
 * Read from the file because the config cannot be imported here without vite
 * resolving a whole build, and one grep for the hook is a fair trade for that.
 */
describe('the api proxies', () => {
  const config = readFileSync(join(process.cwd(), 'vite.config.ts'), 'utf8');

  it('are mounted in preview as well as in dev', () => {
    expect(config).toMatch(/configureServer:\s*mount/);
    expect(config).toMatch(/configurePreviewServer:\s*mount/);
  });

  it('mount both of the game\u2019s two endpoints', () => {
    // Named here so that adding a third proxy without mounting it is caught:
    // the guide is the genie's mind and listen is the game's ears, and either
    // one missing from a deployment is a mode quietly degrading, not an error.
    expect(config).toContain("apiProxy('guide'");
    expect(config).toContain("apiProxy('listen'");
  });
});
