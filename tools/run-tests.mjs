/**
 * Runs vitest from a working directory whose drive letter is a capital.
 *
 * An editor's terminal on Windows can sit in `c:\` while everything vitest
 * resolves says `C:\`. It then loads its own runner twice, under two names, and
 * every file fails before its first test with «Cannot read properties of
 * undefined (reading 'config')». Too late to mend from `vite.config.ts`: by the
 * time that is read, vitest has already looked at where it is.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const cwd = process.cwd().replace(/^[a-z](?=:)/, (drive) => drive.toUpperCase());
const cli = join(
  dirname(createRequire(join(cwd, 'package.json')).resolve('vitest/package.json')),
  'vitest.mjs',
);
const { status } = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd,
  stdio: 'inherit',
});
process.exit(status ?? 1);
