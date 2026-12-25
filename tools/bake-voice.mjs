#!/usr/bin/env node
/**
 * Records every line the genie can say offline, once, at build time.
 *
 *   npm run bake:voice                      # only what is missing
 *   npm run bake:voice -- --list            # what it would record, buying nothing
 *   npm run bake:voice -- --force           # everything again
 *   npm run bake:voice -- --prune           # delete clips no line uses now
 *   npm run bake:voice -- --provider edge   # the free, keyless fallback
 *
 * **Why recorded and not spoken at runtime.** The browser's own speech
 * synthesis is free and offline, but most Android phones have no Arabic voice
 * at all, and the ones that do sound like an adult reading a form. A hosted TTS
 * gets the voice right but costs a call and one to two seconds *before the
 * genie opens its mouth*, every single line — with a five-year-old waiting.
 * Recording is the third option and it beats both: the phrase bank is a closed
 * set, so it can simply be sung once and shipped.
 *
 * The runtime looks a line up by its exact text. A line the model invented has
 * no clip and falls through to speech synthesis, which is the right split: the
 * fixed sentences sound good, the improvised ones still get said.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { DRAWABLES } from '../src/config/drawables.ts';
import { GUIDE_LINES, templatesFor } from '../src/config/guideLines.ts';
import { PARTY_LINES } from '../src/config/partyLines.ts';
import { ENGLISH_LETTERS } from '../src/config/english.ts';
import { ENGLISH_LINES } from '../src/config/englishLines.ts';
import { ARABIC_LETTERS } from '../src/config/arabic.ts';
import { ARABIC_LINES } from '../src/config/arabicLines.ts';
import { pronounce } from '../src/audio/pronounce.ts';
import { ANIMAL_LINES } from '../src/config/animalLines.ts';
import { REPLY_LINES } from '../src/config/replyLines.ts';
import { missionLines } from '../src/config/missions.ts';
import { INTRO_LINES, introPraiseLines, letterNameOf } from '../src/config/introLines.ts';
import { ANIMALS, introLetterOf, introWordOf } from '../src/config/animals.ts';
import { loadDotEnv } from './readEnv.mjs';

loadDotEnv();

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** What ships: recorded, then shaped. */
const CLIPS = join(ROOT, 'public', 'voice');
/**
 * What came back from the provider, before shaping.
 *
 * Kept so that changing how the voice is shaped costs **nothing**: the clips
 * are re-filtered locally instead of re-bought. Re-recording 123 lines is a
 * third of a free month's quota, and the shaping is the part most likely to be
 * adjusted by ear, over and over.
 */
const RAW = join(ROOT, 'assets-source', 'voice-raw');
const MANIFEST = join(ROOT, 'src', 'config', 'voiceClips.ts');

/**
 * How the recorded voice is shaped into the genie's.
 *
 * Chosen by ear from a ladder of eight. `asetrate` raises the pitch **and the
 * formants together**, which is a shorter vocal tract — physically what a
 * *smaller* speaker is — and `atempo` puts the duration back and adds the
 * slowdown. Raising pitch alone, keeping formants, is "the same adult speaking
 * higher" and is audible as a trick at any useful amount.
 *
 * The slowdown matters as much as the pitch: anyone addressing a small child
 * slows down, and the ear reads that as warmth rather than as sluggishness.
 */
/**
 * Pitch is the character; speed is the pace.
 *
 * `speed` was 0.94 — a deliberate six per cent slower, on the reasoning that a
 * child follows a slower voice. Reported from the phone as «يتحدث ببطأ», and
 * it compounds: the recorded voice is already unhurried, the vowelling slows
 * it further, and the slowdown landed on top of both. At 1.0 the voice keeps
 * its own pace, which is the one that was chosen by ear in the first place.
 *
 * Changing either renames every shipped clip — see `clipName` — so a change
 * here re-shapes the whole bank. That costs nothing: the raw audio is kept, so
 * only ffmpeg runs. Follow it with `--prune` to sweep the old names away.
 */
const SHAPE = { pitch: 1.12, speed: 1.0 };
const SOURCE_RATE = 44100;

const FILTER =
  `asetrate=${Math.round(SOURCE_RATE * SHAPE.pitch)},aresample=${SOURCE_RATE},` +
  `atempo=${((1 / SHAPE.pitch) * SHAPE.speed).toFixed(4)}`;

/**
 * Two providers, chosen with `--provider`.
 *
 * **elevenlabs** (the default) is what the game ships with: warmer and more
 * expressive than anything free, and the voice was picked by ear against
 * thirty alternatives. It needs `ELEVENLABS_API_KEY` in the *build* shell —
 * never a `VITE_` variable, never a file. Because recording happens at build
 * time and not at run time, that key never touches the browser, the server, or
 * the bundle: it lives in one terminal for one command.
 *
 * **edge** is the fallback with no key and no account at all, so the bank can
 * always be re-recorded by anyone who clones this repository. Its Arabic voice
 * is a native one, which is the trade: a plainer delivery, a truer accent.
 */
const PROVIDERS = {
  elevenlabs: {
    // Matilda. Chosen by the project owner from the twenty-one voices a free
    // ElevenLabs plan can reach through the API — every Arabic voice on the
    // service is classed `professional` and needs a paid plan.
    voice: 'XrExE9yKIg1WjnnlVkGX',
    model: 'eleven_multilingual_v2',
  },
  edge: {
    voice: 'ar-LB-LaylaNeural',
    pitch: '+0Hz',
    rate: '+0%',
  },
};

const argAfter = (flag, fallback) => {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? (process.argv[at + 1] ?? fallback) : fallback;
};

const providerName = argAfter('--provider', 'elevenlabs');
const provider = PROVIDERS[providerName];
if (!provider) {
  console.error(`
Unknown provider "${providerName}". Use: ${Object.keys(PROVIDERS).join(', ')}
`);
  process.exit(1);
}

const force = process.argv.includes('--force');
const prune = process.argv.includes('--prune');
/**
 * Print what would be recorded and stop, buying nothing.
 *
 * Here for two readers. A person about to spend quota can see the line count
 * and the character count first. And `voiceToolchain.test.ts` runs it on every
 * `npm run verify`, which is the only thing that notices when an ordinary edit
 * to `src/config` breaks the baker's import chain — it broke once and stayed
 * broken, because nothing runs this script except someone who wants a clip.
 */
const listOnly = process.argv.includes('--list');

/**
 * Every sentence a child can actually hear, with the templates expanded.
 *
 * `{name}` is substituted at runtime, so `أحسنت! هذا {name}` is never spoken —
 * `أحسنت! هذا حرف ب` is. The manifest has to hold what is said, not what is
 * written, or every lookup misses.
 *
 * Each expanded line then goes through `pronounce`, which writes in the short
 * vowels the script leaves out. That is what the recorder is given and what the
 * manifest is keyed by, because the runtime looks a clip up by the same
 * function's output — the two must agree exactly or nothing is ever found.
 */
function everyLine() {
  // The party's lines are fixed strings on a session rather than rows in the
  // phrase bank, because they are not things a child chooses between — they are
  // what the genie says about its own state. They still get recorded.
  const lines = new Set([
    ...GUIDE_LINES.greetings,
    ...Object.values(PARTY_LINES),
    ...Object.values(ANIMAL_LINES),
    ...Object.values(REPLY_LINES),
    ...missionLines(),
    // The introduction. Every one of these was a string literal inside the
    // three.js module that plays it, which the baker cannot load — so the whole
    // opening of the animal mode played as silent text while the rest of the
    // game spoke.
    INTRO_LINES.greeting,
    INTRO_LINES.ask,
    INTRO_LINES.meet,
  ]);

  // «ك مثل كلب!», one per animal that has a letter to be introduced by.
  for (const animal of ANIMALS) {
    for (const line of introPraiseLines(letterNameOf(introLetterOf(animal)), introWordOf(animal))) {
      lines.add(line);
    }
  }

  // The English quiz. Its templates expand per letter exactly as the studio's
  // do — and the voice is a native English one, so the letter names and the
  // words come out right rather than as Arabic approximations of them.
  // Both alphabets. The English lines name the letter in English and the
  // Arabic ones in Arabic, and the same recorded voice says each correctly —
  // which is the one place Matilda being a native English speaker helps.
  for (const entry of ARABIC_LETTERS) {
    lines.add(ARABIC_LINES.correct.replace('{name}', entry.name));
    lines.add(
      ARABIC_LINES.word.replace('{name}', entry.name).replace('{word}', entry.word),
    );
  }
  lines.add(ARABIC_LINES.welcome);
  lines.add(ARABIC_LINES.ask);
  lines.add(ARABIC_LINES.again);

  lines.add(ENGLISH_LINES.welcome);
  lines.add(ENGLISH_LINES.ask);
  lines.add(ENGLISH_LINES.again);
  for (const entry of ENGLISH_LETTERS) {
    lines.add(ENGLISH_LINES.correct.replace('{name}', entry.letter));
    lines.add(
      ENGLISH_LINES.word
        .replace('{name}', entry.letter)
        .replace('{word}', `${entry.word} — ${entry.arabic}`),
    );
  }

  for (const drawable of DRAWABLES) {
    const specific = Object.hasOwn(GUIDE_LINES.replies, drawable.id)
      ? GUIDE_LINES.replies[drawable.id]
      : undefined;
    for (const line of specific ?? []) lines.add(line.replace('{name}', drawable.name));

    const templates = templatesFor(drawable);
    for (const template of templates) lines.add(template.replace('{name}', drawable.name));
  }
  return [...lines];
}

/**
 * Stable name from the text *and the voice*.
 *
 * The voice is in the hash on purpose: switching provider or voice has to
 * produce different filenames, or a re-bake would find the old clips already
 * present, skip them, and leave the bank half in one voice and half in another
 * — with nothing anywhere reporting it.
 */
const rawName = (line) =>
  createHash('sha1').update(`${providerName}:${provider.voice}:${line}`, 'utf8').digest('hex').slice(0, 12) + '.mp3';

/** The shipped name carries the shaping too, so changing it renames every file. */
const clipName = (line) =>
  createHash('sha1')
    .update(`${providerName}:${provider.voice}:${SHAPE.pitch}:${SHAPE.speed}:${line}`, 'utf8')
    .digest('hex')
    .slice(0, 12) + '.mp3';

/** Shapes one raw recording into the voice the child hears. */
function shape(from, to) {
  return new Promise((resolve) => {
    const child = spawn(process.env['FFMPEG'] ?? 'ffmpeg',
      ['-y', '-i', from, '-af', FILTER, '-b:a', '128k', to],
      { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', (chunk) => (error += chunk));
    child.on('close', (code) => {
      const size = existsSync(to) ? statSync(to).size : 0;
      if (size === 0 && existsSync(to)) rmSync(to);
      resolve(size > 0 ? { size } : { failed: error.trim().split(String.fromCharCode(10)).at(-1) ?? `ffmpeg exit ${code}` });
    });
  });
}

/** ElevenLabs. The key is read here and nowhere else, and never written down. */
async function recordEleven(line, path) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return { failed: 'ELEVENLABS_API_KEY is not set in this shell' };

  try {
    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${provider.voice}`,
      {
        method: 'POST',
        headers: { 'xi-api-key': key, 'content-type': 'application/json' },
        body: JSON.stringify({ text: line, model_id: provider.model }),
      },
    );
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const body = await response.json();
        detail = body?.detail?.message ?? JSON.stringify(body?.detail ?? body).slice(0, 120);
      } catch {
        // A non-JSON error body is still an error; the status is enough.
      }
      return { failed: detail };
    }

    const audio = Buffer.from(await response.arrayBuffer());
    // A zero-byte or truncated response would ship and play as silence, which
    // reads as a broken genie rather than a missing one.
    if (audio.length < 512) return { failed: `only ${audio.length} bytes came back` };
    writeFileSync(path, audio);
    return { size: audio.length };
  } catch (error) {
    return { failed: String(error) };
  }
}

function record(line, path) {
  if (providerName === 'elevenlabs') return recordEleven(line, path);
  return recordEdge(line, path);
}

function recordEdge(line, path) {
  return new Promise((resolve) => {
    const child = spawn(
      process.platform === 'win32' ? 'python' : 'python3',
      ['-m', 'edge_tts', '--voice', provider.voice, '--pitch', provider.pitch,
       '--rate', provider.rate, '--text', line, '--write-media', path],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let error = '';
    child.stderr.on('data', (chunk) => (error += chunk));
    child.on('close', (code) => {
      const size = existsSync(path) ? statSync(path).size : 0;
      // A zero-byte file is worse than none: it would be shipped, fetched, and
      // play as silence, which reads as a broken genie rather than a missing one.
      if (size === 0 && existsSync(path)) rmSync(path);
      resolve(size > 0 ? { size } : { failed: error.trim().split('\n').at(-1) ?? `exit ${code}` });
    });
  });
}

const lines = everyLine();

if (listOnly) {
  const total = lines.reduce((sum, line) => sum + line.length, 0);
  console.log(`${lines.length} lines, ${total} characters`);
  for (const line of lines) console.log(line);
  process.exit(0);
}

mkdirSync(CLIPS, { recursive: true });
mkdirSync(RAW, { recursive: true });
const manifest = {};
let recorded = 0;
let shaped = 0;
let reused = 0;
let bytes = 0;
const failures = [];

const characters = lines.reduce((total, line) => total + line.length, 0);
console.log(`
${lines.length} lines, ${characters} characters, ${providerName} / ${provider.voice}`);
console.log(`shaping: pitch x${SHAPE.pitch}, speed x${SHAPE.speed}
`);

let stale = 0;

for (const written of lines) {
  const line = pronounce(written);

  const name = clipName(line);
  const shipped = join(CLIPS, name);

  if (!force && existsSync(shipped) && statSync(shipped).size > 0) {
    manifest[line] = name;
    bytes += statSync(shipped).size;
    reused++;
    continue;
  }

  // The bridge across a change in pronunciation.
  //
  // Vowelling a line changes its key, so its clip has to be bought again — and
  // a free plan runs out long before a bank this size is re-recorded. What must
  // *not* happen in the meantime is the genie going silent on lines it has
  // already been paid for: the old recording still says the sentence, merely
  // with the ending the engine guessed. Keeping it under the text it was
  // recorded from is what `SpeechVoice` falls back to, and it costs nothing.
  //
  // Self-clearing: this only runs when the vowelled clip is missing, and
  // `--prune` deletes whatever no key points at any more.
  const previous = join(CLIPS, clipName(written));
  if (line !== written && existsSync(previous) && statSync(previous).size > 0) {
    manifest[written] = clipName(written);
    bytes += statSync(previous).size;
    stale++;
  }

  // The raw recording is bought once and kept. Re-shaping is local and free,
  // which is the whole reason the two stages have separate names.
  const raw = join(RAW, rawName(line));
  if (force || !existsSync(raw) || statSync(raw).size === 0) {
    const got = await record(line, raw);
    if (got.failed) {
      failures.push(`${line}  —  ${got.failed}`);
      process.stdout.write('x');
      continue;
    }
    recorded++;
    process.stdout.write('.');
  }

  const result = await shape(raw, shipped);
  if (result.failed) {
    failures.push(`${line}  —  ffmpeg: ${result.failed}`);
    process.stdout.write('!');
    continue;
  }
  manifest[line] = name;
  bytes += result.size;
  shaped++;
  process.stdout.write('~');
}


const str = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

writeFileSync(
  MANIFEST,
  `/**
 * Recorded lines, keyed by exactly the text that is spoken.
 *
 * Generated by \`tools/bake-voice.mjs\` — do not hand-edit, it is rewritten
 * whole. Voice: ${providerName} / ${provider.voice}.
 *
 * A line that is not here has no recording, which is not a fault: the model
 * invents sentences no build step could have anticipated, and those fall
 * through to the browser's speech synthesis. See \`docs/VOICE.md\`.
 */

/** Where the clips are served from, relative to the site root. */
export const VOICE_BASE = '/voice/';

export const VOICE_CLIPS: Readonly<Record<string, string>> = Object.freeze({
${Object.entries(manifest)
  .map(([line, file]) => `  ${str(line)}: ${str(file)},`)
  .join('\n')}
});
`,
  'utf8',
);

if (prune) {
  const used = new Set(Object.values(manifest));
  let removed = 0;
  for (const file of readdirSync(CLIPS)) {
    if (file.endsWith('.mp3') && !used.has(file)) {
      rmSync(join(CLIPS, file));
      removed++;
    }
  }
  console.log(`\n\npruned ${removed} orphaned clips`);
}

console.log(`

${recorded} newly recorded, ${shaped} shaped, ${reused} unchanged`);
if (stale) {
  console.log(
    `${stale} lines still play the recording made before they were vowelled; ` +
    `re-run to buy those (already-bought raw audio is free to re-shape)`,
  );
}
console.log(`${(bytes / 1024 / 1024).toFixed(2)} MB in public/voice/`);
console.log(`manifest → ${MANIFEST}`);
for (const failure of failures.slice(0, 10)) console.log(`  failed — ${failure}`);
if (failures.length) {
  console.log(`\n${failures.length} lines have no clip and will fall back to speech synthesis.`);
}
console.log('');
