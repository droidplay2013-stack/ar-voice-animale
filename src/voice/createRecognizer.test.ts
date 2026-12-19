import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { FallingBackRecognizer } from './FallingBackRecognizer';
import { WebSpeechRecognizer } from './WebSpeechRecognizer';
import { chooseRecognition, createRecognizer, forgetRecognitionChoice } from './createRecognizer';
import { writeHearingEngine } from './hearingPreference';

/**
 * Which way the game hears.
 *
 * The property worth protecting is the one that makes this safe to ship half
 * finished: **a deployment with no key behaves exactly as the game does
 * today**. Every failure here — no proxy, no key, no network, a browser that
 * cannot record — must end on the browser's own recogniser, not on silence.
 */
const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

class FakeRecorder {
  static supported = true;
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start(): void {
    this.state = 'recording';
  }
  stop(): void {
    this.state = 'inactive';
    this.onstop?.();
  }
}

function withBrowser(options: { records: boolean; mic: boolean }): void {
  const api = globalThis as Record<string, unknown>;
  if (options.records) api.MediaRecorder = FakeRecorder;
  else delete api.MediaRecorder;
  api.navigator = options.mic
    ? { mediaDevices: { getUserMedia: vi.fn() } }
    : { mediaDevices: {} };
}

describe('choosing how the game hears', () => {
  const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  beforeEach(() => {
    forgetRecognitionChoice();
    (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition = class {
      lang = '';
      continuous = false;
      interimResults = false;
      maxAlternatives = 0;
      start(): void {}
      stop(): void {}
      abort(): void {}
      onresult = null;
      onerror = null;
      onend = null;
      onstart = null;
    };
  });

  afterEach(() => {
    forgetRecognitionChoice();
    writeHearingEngine('server');
    delete (globalThis as { SpeechRecognition?: unknown }).SpeechRecognition;
    delete (globalThis as Record<string, unknown>).MediaRecorder;
    if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
    vi.unstubAllGlobals();
  });

  it('hears through the proxy when the server says it holds a key', async () => {
    withBrowser({ records: true, mic: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ready: true }))));

    expect(await chooseRecognition(silent())).toBe(true);
    const ears = createRecognizer(silent(), { locale: 'ar-EG' });

    // Not a bare Scribe: a Scribe with the browser behind it, in case the
    // key is revoked while a child is in the middle of playing.
    expect(ears).toBeInstanceOf(FallingBackRecognizer);
    expect((ears as FallingBackRecognizer).usingFallback).toBe(false);
    expect(ears.locale).toBe('ar-EG');
    ears.dispose();
  });

  it('keeps the browser recogniser when no key is configured', async () => {
    // The shipping state, and the one this whole design is built around.
    withBrowser({ records: true, mic: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ready: false }))));

    expect(await chooseRecognition(silent())).toBe(false);
    const ears = createRecognizer(silent());

    expect(ears).toBeInstanceOf(WebSpeechRecognizer);
    ears.dispose();
  });

  it('keeps the browser recogniser when no proxy is mounted at all', async () => {
    withBrowser({ records: true, mic: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not Found', { status: 404 })));

    expect(await chooseRecognition(silent())).toBe(false);
    expect(createRecognizer(silent())).toBeInstanceOf(WebSpeechRecognizer);
  });

  it('keeps the browser recogniser when the network is down at startup', async () => {
    withBrowser({ records: true, mic: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );

    expect(await chooseRecognition(silent())).toBe(false);
    expect(createRecognizer(silent())).toBeInstanceOf(WebSpeechRecognizer);
  });

  it('does not record on a browser that cannot, however configured', async () => {
    // Asked before the key, so a browser with no MediaRecorder never gets as
    // far as collecting audio it has no way to send.
    withBrowser({ records: false, mic: true });
    const asked = vi.fn(async () => new Response(JSON.stringify({ ready: true })));
    vi.stubGlobal('fetch', asked);

    expect(await chooseRecognition(silent())).toBe(false);
    expect(asked).not.toHaveBeenCalled();
    expect(createRecognizer(silent())).toBeInstanceOf(WebSpeechRecognizer);
  });

  it('hears through the browser when the adult chose the phone', async () => {
    // The whole point of the switch on the start page. Everything else here
    // falls back to the browser because something *failed*; this one does it
    // because somebody asked, and a working proxy must not override them.
    withBrowser({ records: true, mic: true });
    const asked = vi.fn(async () => new Response(JSON.stringify({ ready: true })));
    vi.stubGlobal('fetch', asked);
    writeHearingEngine('device');

    expect(await chooseRecognition(silent())).toBe(false);
    expect(createRecognizer(silent())).toBeInstanceOf(WebSpeechRecognizer);
  });

  it('spares the phone the readiness request it cannot act on', async () => {
    // Not an optimisation: it is a network round trip before the first mode
    // can open, on whatever connection the phone happens to have.
    withBrowser({ records: true, mic: true });
    const asked = vi.fn(async () => new Response(JSON.stringify({ ready: true })));
    vi.stubGlobal('fetch', asked);
    writeHearingEngine('device');

    await chooseRecognition(silent());

    expect(asked).not.toHaveBeenCalled();
  });

  it('does not record without a microphone to record from', async () => {
    withBrowser({ records: true, mic: false });
    const asked = vi.fn(async () => new Response(JSON.stringify({ ready: true })));
    vi.stubGlobal('fetch', asked);

    expect(await chooseRecognition(silent())).toBe(false);
    expect(asked).not.toHaveBeenCalled();
  });
});
