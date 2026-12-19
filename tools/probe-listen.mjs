/**
 * One request to ElevenLabs Scribe, to find out two things before any code is
 * written for it: whether this account may transcribe at all, and how well it
 * hears Arabic.
 *
 * It answers a question the pricing pages do not. The free tier grants ten
 * thousand credits a month and no source states how many minutes of
 * transcription that buys — so the only honest way to find out is to spend one
 * request and read what comes back.
 *
 * Run it on a recorded clip first, then on a phone recording of the child. The
 * second is the one that matters: the clips in `public/voice` are an adult
 * text-to-speech voice, and the whole problem is that engines trained on adults
 * mishear four-year-olds.
 *
 *     ELEVENLABS_API_KEY=... node tools/probe-listen.mjs public/voice/2e34e15aeb66.mp3
 *
 * The key stays in the environment of the command. It is never written to a
 * file and never reaches the browser — on a real device it would live on the
 * server beside the Claude key, for the same reason.
 */

const ENDPOINT = 'https://api.elevenlabs.io/v1/speech-to-text';
/** Scribe v2 is the documented default; v1 still answers if an account is older. */
const MODEL = process.env.SCRIBE_MODEL ?? 'scribe_v2';

const key = process.env.ELEVENLABS_API_KEY;
const file = process.argv[2];

if (!key) {
  console.error('Set ELEVENLABS_API_KEY in the environment of this command.');
  console.error('Rotate the old one first: it was pasted into a chat and is no longer private.');
  process.exit(1);
}
if (!file) {
  console.error('Usage: node tools/probe-listen.mjs <audio file>');
  console.error('Try:   node tools/probe-listen.mjs public/voice/2e34e15aeb66.mp3');
  process.exit(1);
}

const { readFile } = await import('node:fs/promises');
const { basename } = await import('node:path');

let audio;
try {
  audio = await readFile(file);
} catch (error) {
  console.error(`Cannot read ${file}: ${String(error)}`);
  process.exit(1);
}

const body = new FormData();
body.append('model_id', MODEL);
// No language hint: the field name is not confirmed in the reference, and
// automatic detection is itself worth seeing — if it cannot tell the clip is
// Arabic, that is the answer to the whole question.
body.append('file', new Blob([audio]), basename(file));

const started = Date.now();
const response = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'xi-api-key': key },
  body,
});
const took = Date.now() - started;

const text = await response.text();
if (!response.ok) {
  console.error(`HTTP ${response.status} after ${took} ms`);
  console.error(text.slice(0, 600));
  console.error('');
  console.error('401 means the key is wrong. 402 or a quota message means this plan');
  console.error('cannot transcribe — which is the thing worth knowing before building on it.');
  // `process.exit` after an await trips a libuv assertion on Windows. The code
  // is set instead and the script ends on its own.
  process.exitCode = 1;
}

let parsed;
if (response.ok) {
  try {
    parsed = JSON.parse(text);
  } catch {
    console.log(`HTTP ${response.status} in ${took} ms, and not JSON:`);
    console.log(text.slice(0, 600));
  }
}

if (parsed) console.log(`model:    ${MODEL}`);
if (parsed) console.log(`took:     ${took} ms`);
if (parsed) console.log(`language: ${parsed.language_code ?? '—'} (${parsed.language_probability ?? '—'})`);
if (parsed) console.log(`heard:    ${parsed.text ?? '—'}`);
