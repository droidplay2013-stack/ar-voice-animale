import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  forgetReadiness,
  forgetRefusals,
  handleListen,
  keyWorks,
  languageFrom,
  readAudioBody,
  withinRateLimit,
} from '../../api/listen.js';

/**
 * The proxy that holds the ElevenLabs key.
 *
 * Tested here rather than beside the file because the file is plain JavaScript
 * with no build step — it has to run unchanged as a serverless function — and
 * this is where the project's strictness and its test runner live.
 *
 * The thing being protected is a key that bills by the hour. So these are about
 * what happens *before* the service is called: a missing key, an empty clip, an
 * upload too large, and a refusal passed back in a shape the browser can act on.
 */
const AUDIO = new Uint8Array([1, 2, 3, 4]);

function serviceReturning(body: unknown, status = 200): typeof fetch {
  return vi.fn(async () =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  ) as unknown as typeof fetch;
}

/** A service that answers each key as it is told to, and remembers who asked. */
function serviceByKey(answers: Record<string, () => Response>): {
  readonly fetch: typeof fetch;
  readonly asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    fetch: vi.fn(async (_url: string, init?: RequestInit) => {
      const key = (init?.headers as Record<string, string>)['xi-api-key'] as string;
      asked.push(key);
      return (answers[key] as () => Response)();
    }) as unknown as typeof fetch,
  };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** What an account with nothing left answers a clip with. */
const EMPTY = (): Response =>
  json({ detail: { status: 'quota_exceeded', message: 'exceeds your quota of 10000' } }, 401);
const HEARD = (): Response => json({ text: 'جيم', language_code: 'ara' });

/**
 * **The game goes deaf when the credit runs out, and nobody is told.**
 *
 * One free account hears about three thousand answers a month. «عند نفاد رصيد
 * ElevenLabs استخدم هذا المفتاح» — so a second account stands behind the first,
 * and the child whose answer finds the first one empty is the one who must not
 * notice.
 */
describe('a spare key behind the first', () => {
  beforeEach(() => {
    forgetReadiness();
    forgetRefusals();
  });

  it('hears the same clip on the spare when the first account is empty', async () => {
    const service = serviceByKey({ first: EMPTY, spare: HEARD });
    const result = await handleListen(AUDIO, 'audio/webm', {
      apiKeys: ['first', 'spare'],
      fetch: service.fetch,
    });

    expect(result).toMatchObject({ status: 200, body: { text: 'جيم' } });
    expect(service.asked).toEqual(['first', 'spare']);
  });

  it('stops calling itself ready on the word of a key that was just refused', async () => {
    // «Ready» is remembered for a while. A key that ran out in the middle of a
    // lesson makes that memory wrong, so the next mode has to ask again.
    forgetReadiness();
    const good = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    expect(await keyWorks({ apiKey: 'only', fetch: good, now: 1000, fresh: true })).toBe(true);

    const refused = vi.fn(async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;
    await handleListen(AUDIO, 'audio/webm', { apiKey: 'only', fetch: refused, now: 1500 });
    expect(await keyWorks({ apiKey: 'only', fetch: refused, now: 2000 })).toBe(false);
  });

  it('leaves the spare alone while the first can still hear', async () => {
    const service = serviceByKey({ first: HEARD, spare: HEARD });
    await handleListen(AUDIO, 'audio/webm', { apiKeys: ['first', 'spare'], fetch: service.fetch });
    expect(service.asked).toEqual(['first']);
  });

  it('does not ask an empty account again before every answer', async () => {
    // Twice the wait for every word, for the rest of the month.
    const service = serviceByKey({ first: EMPTY, spare: HEARD });
    const options = { apiKeys: ['first', 'spare'], fetch: service.fetch };
    await handleListen(AUDIO, 'audio/webm', { ...options, now: 1000 });
    await handleListen(AUDIO, 'audio/webm', { ...options, now: 5000 });
    await handleListen(AUDIO, 'audio/webm', { ...options, now: 9000 });
    expect(service.asked).toEqual(['first', 'spare', 'spare', 'spare']);
  });

  it('goes back to the first once it has had time to be topped up', async () => {
    let empty = true;
    const service = serviceByKey({ first: () => (empty ? EMPTY() : HEARD()), spare: HEARD });
    const options = { apiKeys: ['first', 'spare'], fetch: service.fetch };
    await handleListen(AUDIO, 'audio/webm', { ...options, now: 1000 });
    empty = false;
    await handleListen(AUDIO, 'audio/webm', { ...options, now: 1000 + 11 * 60_000 });
    expect(service.asked).toEqual(['first', 'spare', 'first']);
  });

  it('does not spend the spare on a clip nobody could read', async () => {
    const service = serviceByKey({
      first: () => json({ detail: { status: 'invalid_content' } }, 400),
      spare: HEARD,
    });
    const result = await handleListen(AUDIO, 'audio/webm', {
      apiKeys: ['first', 'spare'],
      fetch: service.fetch,
    });
    expect(result.status).toBe(400);
    expect(service.asked).toEqual(['first']);
  });

  it('borrows the spare while the first is busy, without giving up on the first', async () => {
    let busy = true;
    const service = serviceByKey({
      first: () => (busy ? json({ detail: { status: 'system_busy' } }, 429) : HEARD()),
      spare: HEARD,
    });
    const options = { apiKeys: ['first', 'spare'], fetch: service.fetch, now: 1000 };
    expect((await handleListen(AUDIO, 'audio/webm', options)).status).toBe(200);
    busy = false;
    await handleListen(AUDIO, 'audio/webm', options);
    expect(service.asked).toEqual(['first', 'spare', 'first']);
  });

  it('says the way is shut when both are empty, so the game uses the browser', async () => {
    const service = serviceByKey({ first: EMPTY, spare: EMPTY });
    const options = { apiKeys: ['first', 'spare'], fetch: service.fetch, now: 1000 };
    expect((await handleListen(AUDIO, 'audio/webm', options)).status).toBe(401);
    // And still tries: resting both would leave nobody to ask.
    await handleListen(AUDIO, 'audio/webm', { ...options, now: 2000 });
    expect(service.asked).toHaveLength(4);
  });

  it('knows a key’s number from a key, which the service calls a bad request', async () => {
    // The long code beside a key in the dashboard. Pasted in place of the key it
    // comes back as a 400, which the browser reads as a bad moment on the
    // network — and goes on recording a child nobody will ever hear.
    const service = serviceByKey({
      number: () =>
        json({ detail: { type: 'authentication_error', code: 'invalid_api_key' } }, 400),
      spare: HEARD,
    });
    const alone = await handleListen(AUDIO, 'audio/webm', {
      apiKeys: ['number'],
      fetch: service.fetch,
    });
    expect(alone.status).toBe(401);

    const backed = await handleListen(AUDIO, 'audio/webm', {
      apiKeys: ['number', 'spare'],
      fetch: service.fetch,
    });
    expect(backed.status).toBe(200);
  });

  it('is not ready on an account with nothing left, though the key is good', async () => {
    // The service answers an empty account's question as readily as a full one's.
    const spent = (): Response => json({ character_count: 9998, character_limit: 10000 });
    const alone = serviceByKey({ first: spent });
    expect(await keyWorks({ apiKeys: ['first'], fetch: alone.fetch, fresh: true })).toBe(false);
  });

  it('is ready on the spare’s credit, and sends the first clip straight to it', async () => {
    const service = serviceByKey({
      first: () => json({ character_count: 10000, character_limit: 10000 }),
      spare: () => json({ character_count: 3, character_limit: 10000, text: 'جيم' }),
    });
    const options = { apiKeys: ['first', 'spare'], fetch: service.fetch, now: 1000 };
    expect(await keyWorks({ ...options, fresh: true })).toBe(true);
    expect(service.asked).toEqual(['first', 'spare']);

    await handleListen(AUDIO, 'audio/webm', { ...options, now: 2000 });
    expect(service.asked).toEqual(['first', 'spare', 'spare']);
  });

  it('lets a paid plan run past its limit', async () => {
    const service = serviceByKey({
      paid: () =>
        json({ character_count: 120, character_limit: 100, can_extend_character_limit: true }),
    });
    expect(await keyWorks({ apiKeys: ['paid'], fetch: service.fetch, fresh: true })).toBe(true);
  });

  it('asks the service again after a key is turned away mid-game', async () => {
    // Or «ready» stays cached for five minutes after it stopped being true.
    const good = (): Response => json({ character_count: 1, character_limit: 10000 });
    const checks = serviceByKey({ first: good });
    await keyWorks({ apiKeys: ['first'], fetch: checks.fetch, now: 1000, fresh: true });
    await handleListen(AUDIO, 'audio/webm', {
      apiKeys: ['first'],
      fetch: serviceByKey({ first: EMPTY }).fetch,
      now: 2000,
    });
    await keyWorks({ apiKeys: ['first'], fetch: checks.fetch, now: 1000 + 5 * 60_000 });
    expect(checks.asked).toHaveLength(2);
  });
});

describe('the listening proxy', () => {
  it('says plainly when no key is configured, and calls nothing', async () => {
    // The shipping state. The browser reads this once and keeps the
    // recogniser it already has, so the game is never worse off unconfigured.
    const service = serviceReturning({});
    const result = await handleListen(AUDIO, 'audio/webm', { apiKey: '', fetch: service });

    expect(result.status).toBe(503);
    expect(service).not.toHaveBeenCalled();
  });

  it('refuses an empty clip without spending a request', async () => {
    const service = serviceReturning({});
    const result = await handleListen(new Uint8Array(), 'audio/webm', {
      apiKey: 'k',
      fetch: service,
    });

    expect(result.status).toBe(400);
    expect(service).not.toHaveBeenCalled();
  });

  it('refuses an upload too large to be a child answering', async () => {
    // Not a quality limit but a bill limit: an unbounded upload on someone
    // else's key is the one mistake here that costs money rather than breaking.
    const service = serviceReturning({});
    const result = await handleListen(new Uint8Array(600 * 1024), 'audio/webm', {
      apiKey: 'k',
      fetch: service,
    });

    expect(result.status).toBe(413);
    expect(service).not.toHaveBeenCalled();
  });

  it('takes the lesson\u2019s language from the request, and nothing else', () => {
    // The English alphabet is answered in English, so the browser sends the
    // lesson's own language with the clip. Checked rather than forwarded: this
    // reaches a request on a key that bills.
    expect(languageFrom('/api/listen?lang=eng')).toBe('eng');
    expect(languageFrom('/api/listen?lang=ar')).toBe('ar');
    expect(languageFrom('/api/listen')).toBeUndefined();
    expect(languageFrom('/api/listen?lang=')).toBeUndefined();
    expect(languageFrom('/api/listen?lang=english'), 'not a language code').toBeUndefined();
    expect(languageFrom('/api/listen?lang=../../etc')).toBeUndefined();
    expect(languageFrom(undefined)).toBeUndefined();
  });

  it('tells the service the child is speaking Arabic', async () => {
    // **The reported fault, and the whole of it.** With no hint the detector
    // guesses, and on a clip of one word — «جيم» — it was guessing English or
    // Turkish and then spelling Arabic phonemes in that language, so no matcher
    // downstream could read the answer. Every line of this game is Arabic;
    // there was never anything to detect.
    let sent: FormData | undefined;
    const service = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
      sent = init?.body as FormData;
      return new Response(JSON.stringify({ text: 'جيم' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    await handleListen(AUDIO, 'audio/webm', { apiKey: 'k', fetch: service });

    expect(sent?.get('language_code'), 'the service was left to guess').toBe('ara');
  });

  it('lets one mode override the language without touching the rest', async () => {
    // The English alphabet is answered in English — «jay», «bee» — and an
    // Arabic engine transliterating foreign phonemes is the same guess in the
    // other direction.
    let sent: FormData | undefined;
    const service = vi.fn(async (_url: unknown, init?: { body?: unknown }) => {
      sent = init?.body as FormData;
      return new Response(JSON.stringify({ text: 'jay' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    await handleListen(AUDIO, 'audio/webm', { apiKey: 'k', language: 'eng', fetch: service });

    expect(sent?.get('language_code')).toBe('eng');
  });

  it('returns what was heard, and what language it thought it was', async () => {
    const service = serviceReturning({
      text: '  اجلس  ',
      language_code: 'ara',
      language_probability: 0.98,
    });
    const result = await handleListen(AUDIO, 'audio/webm', { apiKey: 'k', fetch: service });

    expect(result.status).toBe(200);
    // Trimmed, because the matcher downstream compares words.
    expect(result.body).toMatchObject({ text: 'اجلس', language: 'ara', confidence: 0.98 });
  });

  it('sends the key in a header and never in the body', async () => {
    const service = vi.fn(async (_url: unknown, init: RequestInit) => {
      expect((init.headers as Record<string, string>)['xi-api-key']).toBe('secret');
      expect(String(init.body)).not.toContain('secret');
      return new Response(JSON.stringify({ text: 'اجلس' }), { status: 200 });
    }) as unknown as typeof fetch;

    await handleListen(AUDIO, 'audio/webm', { apiKey: 'secret', fetch: service });

    expect(service).toHaveBeenCalledOnce();
  });

  it('passes a refusal through with its status, rather than flattening it', async () => {
    // 401 is a wrong key and 402 is a plan that cannot transcribe. Those need
    // different answers from whoever is holding the phone, and the browser
    // decides between retrying and giving up on this path entirely.
    for (const status of [401, 402, 429]) {
      const service = serviceReturning({ detail: 'no' }, status);
      const result = await handleListen(AUDIO, 'audio/webm', { apiKey: 'k', fetch: service });
      expect(result.status).toBe(status);
    }
  });

  it('reports an unreachable service as a gateway fault, not a crash', async () => {
    const service = vi.fn(async () => {
      throw new Error('getaddrinfo ENOTFOUND');
    }) as unknown as typeof fetch;

    const result = await handleListen(AUDIO, 'audio/webm', { apiKey: 'k', fetch: service });

    expect(result.status).toBe(502);
  });

  it('calls a set-but-revoked key not ready, rather than ready', async () => {
    // **A set variable is not a working key.** A key revoked at the dashboard
    // but left in `.env` used to answer «ready», and the game then recorded
    // every answer a child gave and had all of them refused — hearing nothing
    // at all, which is worse than the chiming it replaced.
    forgetReadiness();
    const service = vi.fn(async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;

    expect(await keyWorks({ apiKey: 'revoked', fetch: service, fresh: true })).toBe(false);
    expect(service).toHaveBeenCalledOnce();
  });

  it('calls a working key ready', async () => {
    forgetReadiness();
    const service = vi.fn(
      async () => new Response(JSON.stringify({ tier: 'free' }), { status: 200 }),
    ) as unknown as typeof fetch;

    expect(await keyWorks({ apiKey: 'good', fetch: service, fresh: true })).toBe(true);
  });

  it('asks nothing at all when no key is set', async () => {
    forgetReadiness();
    const service = vi.fn() as unknown as typeof fetch;

    expect(await keyWorks({ apiKey: '', fetch: service })).toBe(false);
    expect(service).not.toHaveBeenCalled();
  });

  it('does not ask on every session start', async () => {
    // Every mode asks, and a revoked key does not come back on its own.
    forgetReadiness();
    const service = vi.fn(
      async () => new Response(JSON.stringify({ tier: 'free' }), { status: 200 }),
    ) as unknown as typeof fetch;

    await keyWorks({ apiKey: 'good', fetch: service, now: 1000, fresh: true });
    await keyWorks({ apiKey: 'good', fetch: service, now: 2000 });
    await keyWorks({ apiKey: 'good', fetch: service, now: 3000 });

    expect(service).toHaveBeenCalledOnce();
  });

  it('is not ready when the service cannot be reached at startup', async () => {
    forgetReadiness();
    const service = vi.fn(async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;

    expect(await keyWorks({ apiKey: 'good', fetch: service, fresh: true })).toBe(false);
  });

  it('reads the clip whether the host streamed it or read it first', async () => {
    // **The one thing that would have broken only once deployed.** A serverless
    // host may read the request itself and leave the bytes on `req.body`;
    // iterating a stream something else has drained yields nothing, so every
    // clip would come back «no audio» on the server while the laptop, where the
    // dev middleware hands over an untouched stream, worked perfectly.
    async function* streamed() {
      yield Buffer.from([1, 2, 3]);
      yield Buffer.from([4]);
    }

    const fromStream = await readAudioBody({ [Symbol.asyncIterator]: streamed });
    const fromBody = await readAudioBody({ body: Buffer.from([1, 2, 3, 4]) });

    expect([...fromStream]).toEqual([1, 2, 3, 4]);
    expect([...fromBody]).toEqual([1, 2, 3, 4]);
  });

  it('caps an already-read body as hard as a streamed one', async () => {
    // The host read it, but the bill is still ours: 512 kB either way.
    const huge = await readAudioBody({ body: Buffer.alloc(600 * 1024) });
    const refusal = await handleListen(huge, 'audio/webm', {
      apiKey: 'k',
      fetch: serviceReturning({}),
    });

    expect(refusal.status).toBe(413);
  });

  it('lets a child answer many times a minute, and stops a stuck client', () => {
    const address = '10.0.0.7';
    let allowed = 0;
    for (let i = 0; i < 80; i++) if (withinRateLimit(address, 1000)) allowed++;

    // Enough for a whole session of answering, and bounded.
    expect(allowed).toBeGreaterThan(30);
    expect(allowed).toBeLessThan(80);
    // A later window starts fresh, or a long session would lock itself out.
    expect(withinRateLimit(address, 1000 + 61_000)).toBe(true);
  });
});
