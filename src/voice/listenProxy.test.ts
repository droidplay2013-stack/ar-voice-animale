import { describe, expect, it, vi } from 'vitest';
import {
  forgetReadiness,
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
