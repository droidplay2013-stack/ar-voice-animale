/**
 * The backend proxy that lets the game hear without the phone chiming.
 *
 * **This is the only place an ElevenLabs key may exist.** Every `VITE_*`
 * variable is inlined into the public JavaScript bundle, so a key in the
 * frontend is a published key — the same rule, and the same reason, as
 * `api/guide.js`.
 *
 *   browser --POST (audio bytes)--> here --(ELEVENLABS_API_KEY)--> Scribe
 *           <------------ {text, language} -------------------
 *
 * **Why this exists at all.** Android plays its listening earcon on every
 * `SpeechRecognition.start()`, the page cannot mute it, and the service also
 * ends an utterance on a *pause* rather than on a finished sentence — so «ارسم
 * لي… نجمة» arrives in halves. Both are properties of that one service. A game
 * that records its own audio never calls it: no tone, and the game decides
 * where a sentence ends.
 *
 * Deliberately dependency-free and plain JavaScript, like its neighbour: it
 * runs as a serverless function anywhere that speaks Node 20, and as vite dev
 * middleware during development (see `vite.config.ts`), from this one file.
 *
 * A missing key is a 503, not a crash. The browser reads that once at startup
 * and stays on the Web Speech path — the game is never worse off for this file
 * being unconfigured, which is how it ships today.
 */

const ENDPOINT = 'https://api.elevenlabs.io/v1/speech-to-text';

/** Scribe v2 is the documented default; `SCRIBE_MODEL` overrides it. */
const DEFAULT_MODEL = 'scribe_v2';

/**
 * The language the child is speaking, told to the service rather than guessed.
 *
 * **Automatic detection is wrong for this game's clips.** A whole sentence
 * gives the detector plenty to work with; «جيم» does not. An answer here is one
 * or two words, often under a second, and on those the detector was returning
 * English or Turkish and then transcribing Arabic phonemes into that language's
 * spelling — so the game heard a word that no Arabic matcher could ever read.
 * Reported in exactly those words: «يفهم الكلام العربي كأنه إنجليزي أو تركي».
 *
 * There is nothing to detect here: every line of this game is Arabic, and the
 * one mode that is not passes its own code. Pinning it removes a guess from the
 * path, and a guess on a one-word clip is a coin toss.
 *
 * Confirmed against the live API before being written down, because the comment
 * this replaces was right to refuse an unconfirmed field name: both `ara` and
 * `ar` are accepted, and the service answers with `ara` either way.
 */
const DEFAULT_LANGUAGE = 'ara';

/**
 * The most audio one request may carry.
 *
 * A child's answer is a word or a short sentence — two seconds of Opus is a few
 * kilobytes. This is not a quality limit but a bill limit: an unbounded upload
 * on someone else's key is the one mistake here that costs money rather than
 * breaking.
 */
const MAX_AUDIO_BYTES = 512 * 1024;

/** Requests one address may make in a window, mirroring the guide proxy. */
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;

const buckets = new Map();

export function withinRateLimit(address, now = Date.now()) {
  const bucket = buckets.get(address);
  if (!bucket || now - bucket.since > RATE_WINDOW_MS) {
    buckets.set(address, { since: now, count: 1 });
    return true;
  }
  if (bucket.count >= RATE_LIMIT) return false;
  bucket.count++;
  return true;
}

/**
 * The whole proxy, as a function of its inputs.
 *
 * `audio` is the raw bytes and `type` their mime type. Pure enough to test
 * without a socket or a key, like `handleGuide`.
 */
export async function handleListen(audio, type, options = {}) {
  const apiKey = options.apiKey ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    // Not an error a child ever sees: the game stays on the browser's own
    // recogniser. Said clearly because it is almost always a missing env var.
    return { status: 503, body: { error: 'ELEVENLABS_API_KEY is not set on the server' } };
  }
  if (!audio || audio.length === 0) {
    return { status: 400, body: { error: 'no audio' } };
  }
  if (audio.length > MAX_AUDIO_BYTES) {
    return { status: 413, body: { error: 'audio too long' } };
  }

  const form = new FormData();
  form.append('model_id', options.model ?? process.env.SCRIBE_MODEL ?? DEFAULT_MODEL);
  // See `DEFAULT_LANGUAGE`. The reported code is still passed back below, but it
  // now echoes this pin rather than reporting a detection — so it no longer
  // separates «misheard» from «not speaking Arabic», and nothing reads it as if
  // it did.
  form.append('language_code', options.language ?? process.env.SCRIBE_LANGUAGE ?? DEFAULT_LANGUAGE);
  form.append('file', new Blob([audio], { type: type || 'audio/webm' }), 'speech.webm');

  const fetchImpl = options.fetch ?? fetch;
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'xi-api-key': apiKey },
      body: form,
    });
  } catch (error) {
    // The phone is on a network that cannot reach ElevenLabs. The browser
    // treats this exactly as it treats Chrome's own `network` error.
    return { status: 502, body: { error: `cannot reach the service: ${String(error)}` } };
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    // Passed through rather than flattened: 401 is a wrong key and 402 or a
    // quota message is a plan that cannot transcribe, and those need different
    // answers from whoever is holding the phone.
    return {
      status: response.status,
      body: { error: 'the service refused', detail: detail.slice(0, 400) },
    };
  }

  let parsed;
  try {
    parsed = await response.json();
  } catch {
    return { status: 502, body: { error: 'the service did not answer in JSON' } };
  }

  const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
  return {
    status: 200,
    body: {
      text,
      language: typeof parsed.language_code === 'string' ? parsed.language_code : undefined,
      confidence:
        typeof parsed.language_probability === 'number' ? parsed.language_probability : undefined,
    },
  };
}

/**
 * Whether the key in the environment actually works — asked of the service.
 *
 * **A set variable is not a working key.** A key revoked at the dashboard but
 * left in `.env` answered «ready» to the browser, which then recorded every
 * answer a child gave and had all of them refused: a game that hears nothing at
 * all, which is strictly worse than the chiming it replaced. That is the one
 * failure this whole design was supposed to make impossible.
 *
 * `/v1/user/subscription` is free and does not touch the transcription quota,
 * so this costs a request and no credits. Cached for a few minutes, because
 * every session start asks and a revoked key does not come back on its own.
 */
const READINESS_TTL_MS = 5 * 60_000;
let readiness = { at: 0, ready: false };

export async function keyWorks(options = {}) {
  const apiKey = options.apiKey ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey) return false;

  const now = options.now ?? Date.now();
  if (!options.fresh && now - readiness.at < READINESS_TTL_MS) return readiness.ready;

  const fetchImpl = options.fetch ?? fetch;
  let ready = false;
  try {
    const response = await fetchImpl('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': apiKey },
    });
    ready = response.ok;
  } catch {
    // Cannot reach the service at startup. Said «not ready», so the game keeps
    // the recogniser that needs no network beyond Google's.
    ready = false;
  }
  readiness = { at: now, ready };
  return ready;
}

/** Forgets the cached answer, so the next ask really asks. */
export function forgetReadiness() {
  readiness = { at: 0, ready: false };
}

/** Node request handler, for a serverless function or the dev middleware. */
export default async function handler(req, res) {
  if (req.method === 'GET') {
    // The startup probe. The browser asks once whether this path can hear at
    // all, and picks its recogniser from the answer — so a deployment with no
    // key never records audio it cannot transcribe.
    const ready = await keyWorks();
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ready }));
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'POST only' }));
    return;
  }

  const address =
    req.headers['x-forwarded-for']?.split(',')[0]?.trim() ?? req.socket?.remoteAddress ?? 'unknown';
  if (!withinRateLimit(address)) {
    res.writeHead(429, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'too many requests' }));
    return;
  }

  const audio = await readAudioBody(req);
  const result = await handleListen(audio, req.headers['content-type'], {
    language: languageFrom(req.url),
  });
  res.writeHead(result.status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(result.body));
}

/**
 * The `lang` the caller asked for, if it asked for one it could have meant.
 *
 * The browser sends the lesson's own language — see `ScribeRecognizer` — so
 * that the English alphabet is not transcribed by a service pinned to Arabic.
 * Checked rather than forwarded: this ends up in a request on a key that bills,
 * and anything that is not a bare language code is nothing this game sent.
 * `undefined` falls back to `DEFAULT_LANGUAGE`, which is the right answer for
 * every mode but one.
 */
export function languageFrom(url) {
  if (typeof url !== 'string') return undefined;
  const query = url.indexOf('?');
  if (query < 0) return undefined;
  const asked = new URLSearchParams(url.slice(query + 1)).get('lang');
  return asked && /^[a-z]{2,3}$/.test(asked) ? asked : undefined;
}

/**
 * Reads and caps the request body. Bytes, not text: this is audio.
 *
 * **Two shapes, because two hosts.** The vite dev middleware hands this an
 * untouched stream. A serverless host may have read the request already and
 * left the bytes on `req.body` — and iterating a stream that something else
 * has drained yields nothing at all, so a deployment would answer every clip
 * with «no audio» while working perfectly on the laptop. Taking an
 * already-read body when there is one costs three lines and removes the whole
 * class of failure.
 */
export async function readAudioBody(req) {
  const given = req.body;
  if (given && typeof given !== 'string' && (Buffer.isBuffer(given) || given instanceof Uint8Array)) {
    const bytes = Buffer.isBuffer(given) ? given : Buffer.from(given);
    // Capped on this path too: the host read it, but the bill is still ours.
    return bytes.length > MAX_AUDIO_BYTES ? Buffer.alloc(MAX_AUDIO_BYTES + 1) : bytes;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    // Stopped at the limit rather than after it, so a runaway upload cannot
    // fill this process's memory before it is refused.
    if (size > MAX_AUDIO_BYTES) return Buffer.alloc(MAX_AUDIO_BYTES + 1);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
