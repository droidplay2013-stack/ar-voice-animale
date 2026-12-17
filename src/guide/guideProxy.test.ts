import { describe, expect, it, vi } from 'vitest';
import { DRAWABLES } from '@/config/drawables';
import {
  DRAWABLE_IDS,
  REPLY_SYSTEM_PROMPT,
  MAX_TOKENS,
  SYSTEM_PROMPT,
  buildMessages,
  extractTurn,
  handleGuide,
  readRequest,
  withinRateLimit,
} from '../../api/guide.js';

/**
 * The proxy is plain JavaScript so it can be dropped into any serverless host
 * without a build step, but it is still project code and gets the same
 * treatment. These run against the real file, not a copy of it.
 */
describe('the guide proxy catalogue', () => {
  it('names exactly what the game can draw', () => {
    // Two copies of a list will drift, and the drift would be silent: the client
    // quietly drops ids it does not recognise, so the genie would just start
    // offering fewer and fewer things with nothing in the logs. This is the
    // reason that cannot happen.
    expect([...DRAWABLE_IDS].sort()).toEqual(DRAWABLES.map((d) => d.id).sort());
  });

  it('puts every id in front of the model', () => {
    // A model cannot choose from a list it was not shown.
    for (const id of DRAWABLE_IDS) expect(SYSTEM_PROMPT).toContain(id);
  });
});

describe('readRequest', () => {
  it('accepts the two shapes the game sends', () => {
    expect(readRequest({ kind: 'greet' }).request?.kind).toBe('greet');
    expect(readRequest({ kind: 'respond', choice: 'alif' }).request?.choice).toBe('alif');
  });

  it('refuses anything else before it costs a token', () => {
    // Every one of these is an ordinary 400. None of them should reach the API,
    // because a request that cannot produce a usable turn is money spent on
    // nothing — and an open proxy is someone else's bill.
    expect(readRequest({ kind: 'explain' }).error).toBeDefined();
    expect(readRequest({ kind: 'respond' }).error).toBeDefined();
    expect(readRequest({ kind: 'respond', choice: 'unicorn' }).error).toBeDefined();
    expect(readRequest(null).error).toBeDefined();
    expect(readRequest(['greet']).error).toBeDefined();
    expect(readRequest('greet').error).toBeDefined();
  });

  it('strips a history down to what it is allowed to contain', () => {
    const { request } = readRequest({
      kind: 'greet',
      history: [
        { chose: 'alif', said: 'حسناً' },
        { chose: 'unicorn', said: 'مرحباً' },
        { said: 'ا'.repeat(500) },
        { said: 42 },
        'not an entry',
        null,
      ],
    });

    expect(request?.history).toHaveLength(3);
    // An id the game does not know is dropped from the entry rather than
    // rejecting the request: history is context, not an instruction.
    expect(request?.history[1]?.chose).toBeUndefined();
    expect(request?.history[2]?.said.length).toBe(200);
  });

  it('keeps only the last few turns of a long history', () => {
    const { request } = readRequest({
      kind: 'greet',
      history: Array.from({ length: 40 }, (_, i) => ({ said: `سطر ${i}` })),
    });

    // A client that grows its history forever would grow the bill forever.
    expect(request?.history.length).toBeLessThanOrEqual(8);
    expect(request?.history.at(-1)?.said).toBe('سطر 39');
  });
});

describe('buildMessages', () => {
  it('replays the conversation and ends on what to do now', () => {
    const messages = buildMessages({
      kind: 'respond',
      choice: 'baa',
      history: [{ chose: 'alif', said: 'هذا حرف الألف' }],
    });

    expect(messages[0]?.role).toBe('user');
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: JSON.stringify({ line: 'هذا حرف الألف' }),
    });
    expect(messages.at(-1)?.role).toBe('user');
    expect(messages.at(-1)?.content).toContain('baa');
  });
});

describe('extractTurn', () => {
  it('finds the JSON even when the model wraps it', () => {
    const turn = extractTurn({
      content: [{ type: 'text', text: '```json\n{"line":"أهلاً"}\n```' }],
    });

    // A fence is a formatting slip, not a wrong answer. This only ever *finds*
    // JSON — it never repairs it, and the client validates the result again.
    expect(turn).toEqual({ line: 'أهلاً' });
  });

  it('gives up on anything that is not an object', () => {
    expect(extractTurn({ content: [{ type: 'text', text: 'لا أعرف' }] })).toBeUndefined();
    expect(extractTurn({ content: [{ type: 'text', text: '{broken' }] })).toBeUndefined();
    expect(extractTurn({ content: [{ type: 'text', text: '["a"]' }] })).toBeUndefined();
    expect(extractTurn({})).toBeUndefined();
    expect(extractTurn(undefined)).toBeUndefined();
  });
});

describe('handleGuide', () => {
  it('says plainly when the server has no key, rather than pretending', () => {
    return handleGuide({ kind: 'greet' }, { apiKey: '' }).then((result) => {
      // 503, not 500: nothing is broken, something is unconfigured. The child
      // sees the scripted genie either way.
      expect(result.status).toBe(503);
    });
  });

  it('pins the model and the budget, and sends the key as a header', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ content: [{ type: 'text', text: '{"line":"أهلاً"}' }] }),
      } as Response),
    );

    const result = await handleGuide(
      { kind: 'greet', model: 'something-expensive', max_tokens: 999_999 },
      { apiKey: 'test-key', fetch: fetchImpl as unknown as typeof fetch },
    );

    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string) as { model: string; max_tokens: number };

    // Nothing the client says about the model or the budget is forwarded: those
    // are the two fields that turn an open endpoint into an open wallet.
    expect(sent.model).not.toBe('something-expensive');
    expect(sent.max_tokens).toBe(MAX_TOKENS);
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('test-key');
    expect(result.status).toBe(200);
  });

  it('turns a refusing API into a plain 502 rather than an exception', async () => {
    const result = await handleGuide(
      { kind: 'greet' },
      {
        apiKey: 'test-key',
        fetch: (() => Promise.reject(new Error('DNS'))) as unknown as typeof fetch,
      },
    );

    expect(result.status).toBe(502);
  });
});

describe('withinRateLimit', () => {
  it('lets a normal session through and stops a runaway one', () => {
    const now = Date.now();
    const address = `test-${now}`;

    for (let i = 0; i < 30; i++) expect(withinRateLimit(address, now)).toBe(true);
    expect(withinRateLimit(address, now)).toBe(false);

    // The window is what makes it a limit rather than a quota.
    expect(withinRateLimit(address, now + 61_000)).toBe(true);
  });
});

describe('the reply request', () => {
  it('takes a child\'s words and nothing else', () => {
    const { request, error } = readRequest({ kind: 'reply', said: 'بدي مي', history: [{ said: 'x' }] });
    expect(error).toBeUndefined();
    // The history is dropped on this path rather than forwarded. A request
    // about one sentence needs that sentence; the rest of a child's
    // conversation is not the model's business.
    expect(request).toEqual({ kind: 'reply', said: 'بدي مي', history: [] });
  });

  it('refuses a reply request with nothing said in it', () => {
    expect(readRequest({ kind: 'reply' }).error).toBeTruthy();
    expect(readRequest({ kind: 'reply', said: '   ' }).error).toBeTruthy();
    expect(readRequest({ kind: 'reply', said: 42 }).error).toBeTruthy();
  });

  it('caps how much of a sentence is forwarded', () => {
    const { request } = readRequest({ kind: 'reply', said: 'أ'.repeat(500) });
    expect(request?.said?.length).toBe(160);
  });

  it('asks the model to classify rather than to be the genie', () => {
    const messages = buildMessages({ kind: 'reply', said: 'بدي مي', history: [] });
    // One turn, labelled. Nothing about drawing, no earlier exchange for a
    // sentence in the child's words to attach itself to, and no assistant turn
    // it could be read as continuing.
    expect(messages).toEqual([{ role: 'user', content: 'قال الطفل: بدي مي' }]);
  });

  it('returns only the chosen id, and only if it is one of the game\'s', async () => {
    const answer = (text: string): typeof fetch =>
      (async () =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ content: [{ type: 'text', text }] }),
        })) as unknown as typeof fetch;

    const good = await handleGuide(
      { kind: 'reply', said: 'تعبت' },
      { apiKey: 'k', fetch: answer('{"reply":"tired","line":"أهلاً"}') },
    );
    // `line` is thrown away even though the model offered one: the game says
    // its own sentences, because those are the ones it has recordings of.
    expect(good).toEqual({ status: 200, body: { reply: 'tired' } });

    const invented = await handleGuide(
      { kind: 'reply', said: 'تعبت' },
      { apiKey: 'k', fetch: answer('{"reply":"singALullaby"}') },
    );
    expect(invented.status).toBe(502);

    const prose = await handleGuide(
      { kind: 'reply', said: 'تعبت' },
      { apiKey: 'k', fetch: answer('{"line":"لا بأس يا صغيري"}') },
    );
    expect(prose.status).toBe(502);
  });

  it('sends the classifying prompt for a reply and the genie\'s for a turn', async () => {
    const seen: string[] = [];
    const spy = (async (_url: string, init: RequestInit) => {
      seen.push(JSON.parse(init.body as string).system);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ content: [{ type: 'text', text: '{"reply":"hello"}' }] }),
      });
    }) as unknown as typeof fetch;

    await handleGuide({ kind: 'reply', said: 'مرحبا' }, { apiKey: 'k', fetch: spy });
    expect(seen[0]).toBe(REPLY_SYSTEM_PROMPT);
    expect(seen[0]).not.toBe(SYSTEM_PROMPT);
  });
});
