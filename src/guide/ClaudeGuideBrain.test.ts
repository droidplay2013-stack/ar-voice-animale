import { describe, expect, it, vi } from 'vitest';
import { getDrawable } from '@/config/drawables';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { ClaudeGuideBrain } from './ClaudeGuideBrain';
import type { GuideBrain, GuideTurn } from './GuideBrain';

const SILENT = Logger.create(LogLevel.Silent, new MemorySink());
const ALIF = getDrawable('alif')!;

/** Stands in for the scripted brain, and counts how often it had to step in. */
class StubBrain implements GuideBrain {
  readonly id = 'stub';
  calls = 0;

  greet(): Promise<GuideTurn> {
    this.calls++;
    return Promise.resolve({ line: 'مرحباً من النص المكتوب', expression: 'happy' });
  }

  respondTo(): Promise<GuideTurn> {
    this.calls++;
    return Promise.resolve({ line: 'حاضر', expression: 'excited' });
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

function makeBrain(fetchImpl: typeof fetch, timeoutMs = 50) {
  const fallback = new StubBrain();
  const brain = new ClaudeGuideBrain({
    proxyUrl: '/api/guide',
    timeoutMs,
    fallback,
    logger: SILENT,
    fetch: fetchImpl,
  });
  return { brain, fallback };
}

describe('ClaudeGuideBrain', () => {
  it('greets from the script, without ever asking the proxy', async () => {
    // The greeting is the one line with no earlier turn to hide a delay behind,
    // and with no key configured the call can only ever fail — so it used to
    // buy four seconds of a silent genie, with `pending` refusing the taps of a
    // child who had stopped waiting for him. «في ارسم لي المساعد لا يعرف عن
    // نفسه».
    const asked = vi.fn(() => Promise.resolve(jsonResponse({ line: 'x', expression: 'happy' })));
    const { brain, fallback } = makeBrain(asked as unknown as typeof fetch);

    const turn = await brain.greet();

    expect(asked).not.toHaveBeenCalled();
    expect(fallback.calls).toBe(1);
    expect(turn.line).toBe('مرحباً من النص المكتوب');
  });

  it('still asks the proxy about a drawing', async () => {
    // Only the greeting is scripted. The model's part in this mode is what to
    // say about what the child chose, and that is untouched.
    const asked = vi.fn(() =>
      Promise.resolve(jsonResponse({ line: 'يا له من اختيار!', expression: 'excited' })),
    );
    const { brain } = makeBrain(asked as unknown as typeof fetch);

    const turn = await brain.respondTo(ALIF);

    expect(asked).toHaveBeenCalledTimes(1);
    expect(turn.line).toBe('يا له من اختيار!');
  });

  it('uses what the proxy returns when it is usable', async () => {
    const { brain, fallback } = makeBrain(
      vi.fn(() =>
        Promise.resolve(
          jsonResponse({ line: 'أهلاً بك!', expression: 'excited', offer: ['baa', 'star'] }),
        ),
      ) as unknown as typeof fetch,
    );

    const turn = await brain.respondTo(ALIF);

    expect(turn.line).toBe('أهلاً بك!');
    expect(turn.offer?.map((d) => d.id)).toEqual(['baa', 'star']);
    expect(fallback.calls).toBe(0);
  });

  it('never sends a key, because it does not have one', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(jsonResponse({ line: 'أهلاً' })));
    const { brain } = makeBrain(fetchImpl as unknown as typeof fetch);

    await brain.respondTo(ALIF);

    // The whole security argument in docs/AI.md rests on this: the frontend
    // bundle is public, so anything it could send an auditor could read.
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const serialised = JSON.stringify({ headers: init.headers, body: init.body });
    expect(serialised).not.toMatch(/api[-_]?key|authorization|sk-ant/i);
  });

  it('falls back rather than throwing when the network refuses', async () => {
    const { brain, fallback } = makeBrain(
      vi.fn(() => Promise.reject(new Error('offline'))) as unknown as typeof fetch,
    );

    const turn = await brain.respondTo(ALIF);

    // A child in front of a silent genie is the one outcome that is not allowed.
    expect(turn.line).toBe('حاضر');
    expect(fallback.calls).toBe(1);
  });

  it('falls back when the proxy answers with an error status', async () => {
    const { brain, fallback } = makeBrain(
      vi.fn(() => Promise.resolve(jsonResponse({ error: 'no key' }, 503))) as unknown as typeof fetch,
    );

    await brain.respondTo(ALIF);

    expect(fallback.calls).toBe(1);
  });

  it('falls back when the model returns something the game cannot use', async () => {
    const { brain, fallback } = makeBrain(
      vi.fn(() =>
        // A confident answer naming a letter that does not exist. The contract
        // refuses it; this asserts the brain then does the safe thing.
        Promise.resolve(jsonResponse({ line: 'شاهد!', draw: 'unicorn' })),
      ) as unknown as typeof fetch,
    );

    const turn = await brain.respondTo(ALIF);

    expect(turn.line).toBe('حاضر');
    expect(fallback.calls).toBe(1);
  });

  it('gives up on a slow proxy instead of making the child wait', async () => {
    const { brain, fallback } = makeBrain(
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      ) as unknown as typeof fetch,
      10,
    );

    const turn = await brain.respondTo(ALIF);

    expect(turn.line).toBe('حاضر');
    expect(fallback.calls).toBe(1);
  });

  it('stops asking a proxy that is plainly not there', async () => {
    const fetchImpl = vi.fn(() => Promise.reject(new Error('offline')));
    const { brain } = makeBrain(fetchImpl as unknown as typeof fetch);

    await brain.respondTo(ALIF);
    await brain.respondTo(ALIF);
    expect(brain.isReachable).toBe(false);

    await brain.respondTo(ALIF);
    await brain.respondTo(ALIF);

    // Without this a game deployed with no backend pays the full timeout every
    // single turn — the child waits, repeatedly, to be told nothing.
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('recovers from a single dropped request', async () => {
    let attempt = 0;
    const fetchImpl = vi.fn(() => {
      attempt++;
      return attempt === 1
        ? Promise.reject(new Error('dropped'))
        : Promise.resolve(jsonResponse({ line: 'عدت!' }));
    });
    const { brain } = makeBrain(fetchImpl as unknown as typeof fetch);

    await brain.respondTo(ALIF);
    const turn = await brain.respondTo(ALIF);

    // One bad request on a phone is normal; it must not cost the session.
    expect(turn.line).toBe('عدت!');
    expect(brain.isReachable).toBe(true);
  });

  it('sends the conversation so far, including turns the fallback answered', async () => {
    let attempt = 0;
    const fetchImpl = vi.fn(() => {
      attempt++;
      return attempt === 1
        ? Promise.reject(new Error('dropped'))
        : Promise.resolve(jsonResponse({ line: 'تمام' }));
    });
    const { brain } = makeBrain(fetchImpl as unknown as typeof fetch);

    await brain.respondTo(ALIF);
    await brain.respondTo(ALIF);

    const [, init] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    const sent = JSON.parse(init.body as string) as {
      kind: string;
      choice: string;
      history: { said: string }[];
    };

    expect(sent.kind).toBe('respond');
    expect(sent.choice).toBe('alif');
    // The scripted greeting is in the history: a model handed a conversation
    // with a hole in it starts over, and the genie reads as having forgotten.
    expect(sent.history.map((entry) => entry.said)).toEqual(['حاضر']);
  });
});
