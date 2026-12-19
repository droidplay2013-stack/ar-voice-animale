import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Reads every shader in the project and checks it for one specific mistake.
 *
 * **Why this exists.** A GLSL program that redeclares a local name fails to
 * compile, and three.js *logs* that failure rather than throwing it. The mesh
 * then draws nothing at all. Earlier in this project a `vec3 drift` and a
 * `float drift` in one scope made the whole particle field invisible, and it
 * took a long time to find precisely because nothing anywhere reported an
 * error — the console was clean and the screen was empty.
 *
 * The check used to live in `ParticleField.test.ts` and covered that one
 * shader. There are twelve now, and a scanner that covers one of them is a
 * scanner that will be right up until the moment it matters.
 *
 * Read from **source** rather than from constructed objects: some of these
 * materials belong to classes that cannot be built without a 2D canvas, and a
 * shader nobody can instantiate in a test is exactly the one that goes unread.
 */

const FX = join(process.cwd(), 'src', 'fx');

/**
 * Every shader under `src/fx`, however it is written.
 *
 * Found by **splitting on backticks** rather than by matching a name followed
 * by one. Shaders appear in two forms here — passed inline to a material, and
 * hoisted into a `const NAME_SHADER` several materials share — and a pattern
 * for either is fragile in a way that is easy to miss: any *other* template
 * literal earlier in the file pairs with the shader's opening backtick and
 * swallows it. That is not hypothetical. The first version of this scanner
 * matched `name:` followed by a backtick, found two shaders out of twelve, and
 * its own "did it find anything" check passed — because two is more than none.
 *
 * Splitting has no such failure mode: the odd-numbered pieces of a
 * backtick-split file are exactly its template literals. A shader is then any
 * piece containing `void main()`, wherever it came from.
 */
function shaders(): { file: string; body: string }[] {
  const found: { file: string; body: string }[] = [];

  for (const name of readdirSync(FX)) {
    if (!name.endsWith('.ts') || name.endsWith('.test.ts') || name.endsWith('.d.ts')) continue;
    const source = readFileSync(join(FX, name), 'utf8');

    source.split('`').forEach((piece, index) => {
      if (index % 2 === 1 && piece.includes('void main()')) found.push({ file: name, body: piece });
    });
  }
  return found;
}

describe('every shader in src/fx', () => {
  it('is found by the scanner at all', () => {
    // A scanner that silently matches nothing passes every test below it. This
    // is the line that stops this whole file quietly becoming decoration.
    const all = shaders();
    expect(all.length).toBeGreaterThanOrEqual(6);
    expect(new Set(all.map((one) => one.file)).size).toBeGreaterThanOrEqual(3);
  });

  it('declares every local exactly once', () => {
    const offences: string[] = [];

    for (const { file, body } of shaders()) {
      const main = body.slice(body.indexOf('void main()'));
      const declared = [
        ...main.matchAll(/^\s*(?:float|int|bool|vec[234]|mat[234])\s+(\w+)\s*[=;]/gm),
      ].map((match) => match[1] as string);

      const duplicated = declared.filter((name, index) => declared.indexOf(name) !== index);
      for (const name of new Set(duplicated)) {
        offences.push(`${file}: "${name}" is declared twice`);
      }
    }

    // three logs a compile failure and carries on drawing nothing, so the whole
    // cost of this mistake is paid in debugging rather than in an error.
    expect(offences).toEqual([]);
  });

  /**
   * Words GLSL ES will not let you use as a name, however harmless they look.
   *
   * Not a complete list of the specification's reserved words — a complete list
   * is mostly keywords nobody would reach for. These are the ones that read as
   * perfectly ordinary variable names in a graphics shader, which is exactly
   * why one of them gets written. `half` was written here, in a half-vector,
   * which is what a half-vector is called.
   */
  const RESERVED = [
    'half',
    'fixed',
    'double',
    'long',
    'short',
    'unsigned',
    'input',
    'output',
    'cast',
    'sizeof',
    'union',
    'namespace',
    'using',
    'common',
    'partition',
    'active',
    'resource',
    'superp',
  ];

  /**
   * Built-ins a local must not take the name of AND then call.
   *
   * GLSL lets a variable shadow a built-in's name quietly; what it will not
   * forgive is calling the built-in afterwards. So the test asks for both:
   * `distance` as a plain float is fine and ships in GuideCharacter, while a
   * `float step` in a shader that also calls `step()` will not compile. The
   * gem shader carries a comment recording that exact mistake — «Named texel,
   * not step» — and a comment is not a test, which is why a loop counter
   * called `step` reached the glow shader months later.
   */
  const BUILTINS = [
    'step',
    'mix',
    'clamp',
    'smoothstep',
    'length',
    'normalize',
    'distance',
    'reflect',
    'refract',
    'floor',
    'fract',
    'pow',
    'exp',
    'sqrt',
    'texture',
  ];

  /** Every name declared inside a shader's body, locals and loop counters. */
  function locals(body: string): { name: string; file: string }[] {
    const main = body.slice(body.indexOf('void main()'));
    return [
      ...main.matchAll(
        /(?:^|\(|\s)(?:float|int|bool|vec[234]|mat[234]|ivec[234]|bvec[234])\s+(\w+)\s*[=;)]/gm,
      ),
    ].map((match) => ({ name: match[1] as string, file: '' }));
  }

  it('never names a local something GLSL ES has reserved', () => {
    // three logs the compile failure and draws nothing. The console stays
    // clean, the draw call stays healthy, and the effect is simply absent.
    const offences: string[] = [];

    for (const { file, body } of shaders()) {
      for (const { name } of locals(body)) {
        if (RESERVED.includes(name)) offences.push(`${file}: "${name}" is reserved`);
      }
    }

    expect(offences).toEqual([]);
  });

  it('never names a local over a built-in the same shader calls', () => {
    const offences: string[] = [];

    for (const { file, body } of shaders()) {
      for (const { name } of locals(body)) {
        if (!BUILTINS.includes(name)) continue;
        // A declaration has no parenthesis, so this only matches a call.
        if (new RegExp(`\\b${name}\\s*\\(`).test(body)) {
          offences.push(`${file}: "${name}" shadows a built-in it calls`);
        }
      }
    }

    expect(offences).toEqual([]);
  });

  it('finds the locals it claims to be checking', () => {
    // The two checks above pass trivially if the pattern matches nothing —
    // which is how the first version of the scanner in this file went wrong.
    const found = shaders().flatMap(({ body }) => locals(body));

    expect(found.length).toBeGreaterThan(40);
    expect(found.some((one) => one.name === 'texel')).toBe(true);
  });

  it('closes every block it opens', () => {
    for (const { file, body } of shaders()) {
      const opens = (body.match(/\{/g) ?? []).length;
      const closes = (body.match(/\}/g) ?? []).length;
      expect(opens, `${file} has unbalanced braces`).toBe(closes);
    }
  });
});
