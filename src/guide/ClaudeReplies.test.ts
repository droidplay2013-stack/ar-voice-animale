import { describe, expect, it, vi } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { ClaudeReplies } from './ClaudeReplies';

/**
 * What this file is about: **the child must never wait on this.**
 *
 * The scripted «لم أسمعك جيداً» is what the game said before any of this
 * existed and is what it says whenever the proxy cannot answer. So every test
 * here is a way of failing, and all of them have the same shape — `undefined`,
 * promptly, with the caller none the wiser.
 */

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

function answering(body: unknown, ok = true): typeof fetch {
  return vi.fn(async () =>
    Promise.resolve({ ok, status: ok ? 200 : 502, json: async () => body }),
  ) as unknown as typeof fetch;
}

function makeReplies(fetchImpl: typeof fetch): ClaudeReplies {
  return new ClaudeReplies(silent(), { proxyUrl: '/api/guide', fetchImpl, timeoutMs: 50 });
}

describe('ClaudeReplies', () => {
  it('returns the reply the proxy chose', async () => {
    const replies = makeReplies(answering({ reply: 'wants' }));
    await expect(replies.forWhatWasSaid('بدي مي')).resolves.toBe('wants');
  });

  it('sends the words as a reply request and nothing else', async () => {
    const fetchImpl = answering({ reply: 'hello' });
    await makeReplies(fetchImpl).forWhatWasSaid('  مرحبا فوفو  ');

    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      RequestInit,
    ];
    // Trimmed, and no history: a request about one sentence carries that
    // sentence. Anything else here would be the child's conversation, which
    // this is not entitled to.
    expect(JSON.parse(init.body as string)).toEqual({ kind: 'reply', said: 'مرحبا فوفو' });
  });

  it('refuses a reply this game has no recording for', async () => {
    // The proxy validated against its own copy of the list. If the two have
    // drifted, an id arrives that names nothing here — and the genie would
    // open its mouth and produce silence, which reads as the game breaking.
    const replies = makeReplies(answering({ reply: 'singALullaby' }));
    await expect(replies.forWhatWasSaid('بدي مي')).resolves.toBeUndefined();
  });

  it('gives nothing back when the proxy refuses, errors, or is not there', async () => {
    await expect(
      makeReplies(answering({ error: 'no key' }, false)).forWhatWasSaid('بدي مي'),
    ).resolves.toBeUndefined();

    const throwing = vi.fn(async () => Promise.reject(new Error('offline')));
    await expect(
      makeReplies(throwing as unknown as typeof fetch).forWhatWasSaid('بدي مي'),
    ).resolves.toBeUndefined();
  });

  it('does not ask about silence', async () => {
    const fetchImpl = answering({ reply: 'unclear' });
    await expect(makeReplies(fetchImpl).forWhatWasSaid('   ')).resolves.toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('stops asking after it has failed enough times', async () => {
    // A proxy that is absent answers instantly and costs nothing. A proxy that
    // is *slow* costs the child this wait on every unanswered question, and
    // the whole point of the feature is that it is faster than giving up.
    const throwing = vi.fn(async () => Promise.reject(new Error('offline')));
    const replies = makeReplies(throwing as unknown as typeof fetch);

    for (let attempt = 0; attempt < 3; attempt++) await replies.forWhatWasSaid('بدي مي');
    expect(replies.isReachable).toBe(false);

    const calls = throwing.mock.calls.length;
    await replies.forWhatWasSaid('بدي مي');
    expect(throwing.mock.calls.length).toBe(calls);
  });

  it('forgives a single failure once it is answering again', async () => {
    // One lost request on a phone changing cell towers is not a broken proxy,
    // and holding it against the session would turn a hiccup into an outage.
    const replies = new ClaudeReplies(silent(), {
      proxyUrl: '/api/guide',
      timeoutMs: 50,
      fetchImpl: vi
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ ok: true, status: 200, json: async () => ({ reply: 'tired' }) })
        .mockResolvedValue({
          ok: true,
          status: 200,
          json: async () => ({ reply: 'tired' }),
        }) as unknown as typeof fetch,
    });

    await replies.forWhatWasSaid('بدي مي');
    await expect(replies.forWhatWasSaid('تعبت')).resolves.toBe('tired');

    const throwing = vi.fn(async () => Promise.reject(new Error('offline')));
    const second = makeReplies(throwing as unknown as typeof fetch);
    await second.forWhatWasSaid('بدي مي');
    await second.forWhatWasSaid('بدي مي');
    expect(second.isReachable).toBe(true);
  });
});
