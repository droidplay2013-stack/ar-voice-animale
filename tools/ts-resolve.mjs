/**
 * Lets the build-time tools import the game's own source files.
 *
 * **Why this exists.** The tools are plain node scripts that read the line
 * banks and configuration straight out of `src/`, so that a line is recorded
 * from the same text the game will say — no second copy to drift. Node can
 * strip the types, but it cannot resolve the two things every file in `src/`
 * takes for granted, because both are the bundler's job:
 *
 *  - the `@/` alias, which `tsconfig.json` maps to `src/`;
 *  - imports with no file extension, which `moduleResolution: "bundler"`
 *    allows and node's ESM resolver does not.
 *
 * Without this, `npm run bake:voice` dies on the first `./arabic` it meets.
 * It died for exactly that reason once already, silently, because nothing runs
 * the baker except a person who wants a new clip — see `voiceToolchain.test.ts`,
 * which now loads the same chain the baker does so a broken import fails in
 * `npm run verify` instead of months later.
 *
 * Deliberately not a transform. It only answers «where is this file», which is
 * the one question node gets wrong here; the type stripping stays node's.
 */
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');

/** The first of `x.ts`, `x.tsx`, `x/index.ts` that is actually a file. */
function firstReal(path) {
  const tries = [path, `${path}.ts`, `${path}.tsx`, join(path, 'index.ts')];
  return tries.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    // Bare package names and URLs are node's own business.
    const aliased = specifier.startsWith('@/') ? join(SRC, specifier.slice(2)) : undefined;
    const relative =
      specifier.startsWith('.') && context.parentURL?.startsWith('file:')
        ? resolvePath(dirname(fileURLToPath(context.parentURL)), specifier)
        : undefined;
    const path = aliased ?? relative;
    if (path === undefined) return nextResolve(specifier, context);

    const found = firstReal(path);
    if (found === undefined) return nextResolve(specifier, context);
    return { url: pathToFileURL(found).href, shortCircuit: true };
  },
});
