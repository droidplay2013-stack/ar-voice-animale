/**
 * Reads `.env` into `process.env`, for the tools that run outside Vite.
 *
 * The dev server loads `.env` itself (see `loadServerKeys` in `vite.config.ts`),
 * so a key put there reaches the game — and then a tool run by hand in the same
 * project could not see it, and said «ELEVENLABS_API_KEY is not set» at someone
 * who had set it in the only place the project ever asks for it. One file, one
 * answer.
 *
 * Deliberately tiny and deliberately not a dependency: it handles `KEY=value`,
 * blank lines and `#` comments, which is all this project's `.env` has ever
 * held. A real value already in the environment wins, so a one-off
 * `ELEVENLABS_API_KEY=… npm run …` still overrides the file.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function loadDotEnv(file = join(ROOT, '.env')) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const split = line.indexOf('=');
    if (split <= 0) continue;
    const name = line.slice(0, split).trim();
    // Quotes are stripped because a person copying a key out of a dashboard
    // often brings them along, and a quoted key fails as an unquoted one
    // never would — with a 401 rather than a parse error.
    const value = line.slice(split + 1).trim().replace(/^['"]|['"]$/g, '');
    if (value && !process.env[name]) process.env[name] = value;
  }
}
