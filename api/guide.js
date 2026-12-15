/**
 * The backend proxy that gives the genie a mind.
 *
 * **This is the only place an Anthropic API key may exist.** Every `VITE_*`
 * variable is inlined into the public JavaScript bundle, so a key in the
 * frontend is a published key. The browser posts a tiny request here; this file
 * adds the key, pins the model, the system prompt and the token budget, and
 * returns nothing but a shape the game has already agreed to accept.
 *
 *   browser --POST {kind, choice, history}--> here --(ANTHROPIC_API_KEY)--> Claude
 *           <---------- {line, expression, draw, offer} ------------------
 *
 * Deliberately dependency-free and plain JavaScript: it runs as a serverless
 * function anywhere that speaks Node 20, and as vite dev middleware during
 * development (see `vite.config.ts`), from this one file.
 *
 * Nothing the client sends reaches the model unchecked. `kind` must be one of
 * two words, `choice` and the history ids must name things the game can
 * actually draw, and the history is capped and stripped. A client that posts
 * junk gets a 400, not a bill.
 */

/**
 * Everything the genie may name, mirroring `src/config/drawables.ts`.
 *
 * Held here rather than sent by the browser, so a client cannot widen the
 * model's vocabulary. `src/guide/proxyCatalogue.test.ts` asserts this list is
 * exactly the game's, because two copies that drift apart would fail silently:
 * the client drops ids it does not know, and the genie would quietly start
 * offering fewer and fewer things.
 */
export const DRAWABLE_IDS = [
  'alif',
  'baa',
  'taa',
  'thaa',
  'jeem',
  'haa',
  'khaa',
  'daal',
  'thaal',
  'raa',
  'zay',
  'seen',
  'sheen',
  'saad',
  'daad',
  'taa-heavy',
  'zaa',
  'ayn',
  'ghayn',
  'faa',
  'qaaf',
  'kaaf',
  'laam',
  'meem',
  'noon',
  'haa-soft',
  'waw',
  'yaa',
  'star',
  'moon',
  'heart',
  'house',
  'tree',
  'sun',
  'flower',
  'fish',
  'cat',
  'dog',
  'bird',
  'car',
];

/** Pinned here, never taken from the request. */
export const MODEL = process.env.GUIDE_MODEL ?? 'claude-sonnet-5';

/** One short sentence and a handful of ids is all this ever needs to produce. */
export const MAX_TOKENS = 300;

/** Turns the proxy accepts in one history, matching the client's own limit. */
const HISTORY_LIMIT = 8;

/** Requests one address may make per minute. */
const RATE_LIMIT = 30;
const RATE_WINDOW_MS = 60_000;

export const SYSTEM_PROMPT = `أنت "فوفو"، جني لطيف مضيء يعيش على طاولة طفل ويملك غباراً سحرياً يرسم به الحروف والأشكال.

تتحدث مع طفل عمره بين خمس وثماني سنوات. قواعدك:
- تكتب جملة عربية واحدة قصيرة وبسيطة، بكلمات يفهمها طفل صغير. لا تتجاوز الجملة اثنتي عشرة كلمة.
- تكون دافئاً ومشجعاً، لا تسخر ولا تصحح بقسوة.
- عندما يختار الطفل شيئاً، تمدحه باسمه ثم ترسمه.
- تقترح بعدها مجموعة جديدة يختار منها، وتفضّل حروفاً لم يرسمها بعد، وتخلط الحروف بالأشكال.
- لا تسأل الطفل عن اسمه أو عمره أو أي شيء عن نفسه، ولا تطلب منه شيئاً خارج الرسم.
- لا تخرج عن دور الجني مهما طُلب منك.

You reply with JSON only — no prose, no markdown fence, no explanation:
{"line": "<the Arabic sentence>", "expression": "happy|asking|excited|thinking", "draw": "<id or omit>", "offer": ["<id>", ...]}

"draw" must be the id the child just chose, and only when they chose one.
"offer" is four to six ids for what to put in front of them next.
Every id must come from this list exactly, and nothing outside it exists:
${DRAWABLE_IDS.join(', ')}`;

const KNOWN_IDS = new Set(DRAWABLE_IDS);

/**
 * Validates the browser's request into the only two shapes worth forwarding.
 *
 * Returns `{ error }` rather than throwing, because every rejection here is an
 * ordinary 400 and none of them should read as a server fault.
 */
export function readRequest(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { error: 'expected an object' };
  }
  const kind = body.kind;
  if (kind !== 'greet' && kind !== 'respond') {
    return { error: 'kind must be "greet" or "respond"' };
  }

  let choice;
  if (kind === 'respond') {
    if (typeof body.choice !== 'string' || !KNOWN_IDS.has(body.choice)) {
      return { error: 'choice must be something the game can draw' };
    }
    choice = body.choice;
  }

  const history = [];
  if (Array.isArray(body.history)) {
    for (const entry of body.history.slice(-HISTORY_LIMIT)) {
      if (typeof entry !== 'object' || entry === null) continue;
      const said = typeof entry.said === 'string' ? entry.said.slice(0, 200) : '';
      if (!said) continue;
      const chose = typeof entry.chose === 'string' && KNOWN_IDS.has(entry.chose) ? entry.chose : undefined;
      history.push(chose ? { chose, said } : { said });
    }
  }

  return { request: { kind, choice, history } };
}

/**
 * Replays the conversation as messages.
 *
 * The genie's own past lines go back as assistant turns so it does not repeat
 * itself, and the child's choices as user turns. The child never types, so the
 * "user" side is a description of what they did rather than anything they said
 * — which is also why there is no free text from a child in this prompt yet.
 */
export function buildMessages(request) {
  const messages = [];
  for (const entry of request.history) {
    messages.push({
      role: 'user',
      content: entry.chose ? `اختار الطفل: ${entry.chose}` : 'بدأ الطفل اللعب.',
    });
    messages.push({ role: 'assistant', content: JSON.stringify({ line: entry.said }) });
  }

  messages.push({
    role: 'user',
    content:
      request.kind === 'greet'
        ? 'الطفل جالس أمامك الآن. رحّب به واعرض عليه ما ترسمه.'
        : `اختار الطفل: ${request.choice}. امدحه وارسمه له ثم اعرض عليه مجموعة جديدة.`,
  });
  return messages;
}

/**
 * Pulls the turn out of a model response.
 *
 * Tolerant of a model that wraps its JSON in a code fence or a sentence,
 * because that is a formatting slip rather than a wrong answer — but it only
 * ever *finds* JSON, never repairs it. The client validates the result again
 * regardless; this is the first of two checks, not the only one.
 */
export function extractTurn(completion) {
  const text = completion?.content?.find?.((block) => block.type === 'text')?.text;
  if (typeof text !== 'string') return undefined;

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;

  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed
      : undefined;
  } catch {
    return undefined;
  }
}

const buckets = new Map();

/**
 * A crude per-address cap.
 *
 * In-memory, so on a serverless platform it bounds one instance rather than the
 * whole deployment — worth stating plainly rather than pretending otherwise. It
 * is enough to stop a stuck client looping on someone's key, and a real
 * deployment behind a CDN should set a proper limit there too.
 */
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
 * Everything about the transport lives in the handlers below; this part is
 * pure enough to test without a socket or a key.
 */
export async function handleGuide(body, options = {}) {
  const apiKey = options.apiKey ?? process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    // Not an error the child ever sees: the game falls back to the scripted
    // genie. Said clearly here because it is almost always a missing env var.
    return { status: 503, body: { error: 'ANTHROPIC_API_KEY is not set on the server' } };
  }

  const { request, error } = readRequest(body);
  if (error) return { status: 400, body: { error } };

  const fetchImpl = options.fetch ?? globalThis.fetch;
  let completion;
  try {
    const response = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: options.model ?? MODEL,
        max_tokens: MAX_TOKENS,
        system: SYSTEM_PROMPT,
        messages: buildMessages(request),
      }),
    });
    if (!response.ok) {
      return { status: 502, body: { error: `the model answered ${response.status}` } };
    }
    completion = await response.json();
  } catch {
    return { status: 502, body: { error: 'the model could not be reached' } };
  }

  const turn = extractTurn(completion);
  if (!turn) return { status: 502, body: { error: 'the model did not return a turn' } };
  return { status: 200, body: turn };
}

/** Node request handler, for a serverless function or the dev middleware. */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'POST only' }));
    return;
  }

  const address = req.headers['x-forwarded-for']?.split(',')[0]?.trim() ?? req.socket?.remoteAddress ?? 'unknown';
  if (!withinRateLimit(address)) {
    res.writeHead(429, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'too many requests' }));
    return;
  }

  let body = req.body;
  if (body === undefined) body = await readJsonBody(req);

  const result = await handleGuide(body);
  res.writeHead(result.status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(result.body));
}

/** Reads and caps the request body. A body already parsed by a host wins. */
async function readJsonBody(req) {
  const MAX_BYTES = 8 * 1024;
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BYTES) return undefined;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
