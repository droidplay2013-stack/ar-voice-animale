import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { FallingBackRecognizer } from './FallingBackRecognizer';
import { WebSpeechRecognizer } from './WebSpeechRecognizer';
import {
  chooseRecognition,
  createRecognizer,
  forgetRecognitionChoice,
  serverCanHear,
} from './createRecognizer';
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
    // Said out loud now that the default is the browser's own engine. This test
    // is about what happens once somebody has chosen the server, and leaning on
    // a default to say so left it testing the default instead.
    writeHearingEngine('server');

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

  it('gives the browser somewhere to fall back to when Google is unreachable', async () => {
    // **The fault this exists for.** Chrome does not recognise speech on the
    // device: it ships the audio to Google. Where that service cannot be
    // reached — a network or a country that blocks it, an Android with its
    // speech service off — Chrome reports `network` and then transcribes
    // nothing, for ever, on a connection that is otherwise perfectly fine.
    // Reported from the deployed game: «عند وضع المايك على web speech تظهر له
    // رسالة خطأ لا يصل الإنترنت مع أنه شابك إنترنت».
    //
    // The adult's choice still stands — the browser's ears are the ones that
    // open. What changes is that the game now has another way to hear when
    // they produce nothing, instead of printing a sentence and giving up.
    withBrowser({ records: true, mic: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ready: true }))));
    writeHearingEngine('device');

    expect(await chooseRecognition(silent())).toBe(false);
    // The probe is not awaited, so the answer lands after this turn of the
    // event loop rather than before `chooseRecognition` returns — which is the
    // whole point of it being fired the way it is.
    await new Promise((settle) => setTimeout(settle, 0));
    expect(serverCanHear()).toBe(true);

    const ears = createRecognizer(silent());
    expect(ears).toBeInstanceOf(FallingBackRecognizer);
    ears.dispose();
  });

  it('leaves the browser bare when there is nowhere to fall back to', async () => {
    // The property that made the whole choice safe to ship: a deployment with
    // no key behaves exactly as the game did before any of this existed. A
    // wrapper here would be a wrapper around a swap that can only fail.
    withBrowser({ records: true, mic: true });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('Not Found', { status: 404 })));
    writeHearingEngine('device');

    expect(await chooseRecognition(silent())).toBe(false);
    await new Promise((settle) => setTimeout(settle, 0));
    expect(serverCanHear()).toBe(false);
    expect(createRecognizer(silent())).toBeInstanceOf(WebSpeechRecognizer);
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

  it('never makes the first mode wait for the readiness request', async () => {
    // **The property this has always been about.** It used to be kept by not
    // asking at all, on the reasoning that the answer could not change
    // anything. It can now: it is what decides whether there is a second way
    // to hear when the browser's way turns out not to work on this phone. So
    // the question is asked and simply not waited for — and *that* is what is
    // asserted, by handing it a request that never answers.
    withBrowser({ records: true, mic: true });
    const asked = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', asked);
    writeHearingEngine('device');

    expect(await chooseRecognition(silent())).toBe(false);
    expect(asked).toHaveBeenCalled();
    // And with the answer still in flight, nothing pretends to know it.
    expect(serverCanHear()).toBe(false);
  });

  it('does not record without a microphone to record from', async () => {
    withBrowser({ records: true, mic: false });
    const asked = vi.fn(async () => new Response(JSON.stringify({ ready: true })));
    vi.stubGlobal('fetch', asked);

    expect(await chooseRecognition(silent())).toBe(false);
    expect(asked).not.toHaveBeenCalled();
  });
});
