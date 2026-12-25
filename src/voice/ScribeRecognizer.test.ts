import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { SpeechErrorCode, type SpeechError, type SpeechResult } from './SpeechRecognizer';
import { ScribeRecognizer } from './ScribeRecognizer';

/**
 * Hearing without the phone chiming.
 *
 * Two things are being checked, and the first is the whole point of the file:
 * **a sentence is not cut at a pause.** Chrome settles an utterance whenever
 * the room goes quiet, so «ارسم لي…» and then «نجمة» arrive as two fragments
 * and the second is discarded. Here the game owns the boundary and waits long
 * enough for a four-year-old to think.
 *
 * The second is that none of this can leave the game deaf: a refusal, a dead
 * network or a browser that cannot record must be reported, not swallowed.
 */
const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** The level the room is at, driven by each test. */
let loudness = 0;

class FakeRecorder {
  static made: FakeRecorder[] = [];
  state = 'inactive';
  mimeType = 'audio/webm';
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;

  constructor() {
    FakeRecorder.made.push(this);
  }

  start(): void {
    this.state = 'recording';
  }

  /**
   * Mirrors the real ordering: the data arrives first, then the stop event.
   *
   * Worth being exact about. An earlier version of this fake delivered the
   * chunk on `start` instead, and that passed every test but one — the one
   * where a segment is begun and ended inside the same tick, which is what a
   * genie finishing a line does.
   */
  stop(): void {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['audio']) });
    this.onstop?.();
  }
}

class FakeAnalyser {
  fftSize = 1024;
  constructor(private readonly context: { state: string }) {}
  getFloatTimeDomainData(into: Float32Array): void {
    // **Silence while the context is suspended**, which is what a real one
    // does and the whole reason this fake knows about the context at all. A
    // fake that handed over the room's loudness regardless made a deaf
    // recogniser look like a working one.
    into.fill(this.context.state === 'running' ? loudness : 0);
  }
}

function installBrowser(): void {
  const api = globalThis as Record<string, unknown>;
  FakeRecorder.made = [];
  api.MediaRecorder = FakeRecorder;
  api.AudioContext = class {
    // **Suspended, like the real one.** Chrome starts a context suspended
    // unless it was built inside a user gesture, and this one never is — it is
    // built after `getUserMedia` resolves. A fake that started running hid the
    // bug that made the whole class deaf.
    state = 'suspended';
    createAnalyser(): FakeAnalyser {
      return new FakeAnalyser(this);
    }
    createMediaStreamSource(): { connect(): void; disconnect(): void } {
      return { connect: () => undefined, disconnect: () => undefined };
    }
    async resume(): Promise<void> {
      if (!contextResumes) return;
      this.state = 'running';
    }
    close(): Promise<void> {
      return Promise.resolve();
    }
  };
  api.navigator = {
    mediaDevices: {
      getUserMedia: vi.fn(async () => {
        // Counted, because *when* the microphone is asked for is itself a
        // behaviour: asking while the genie is speaking cuts him off.
        asked++;
        return { getTracks: () => [{ stop: () => undefined }] };
      }),
    },
  };
}

/** Starts, and waits out the microphone promise so a segment is recording. */
async function listening(ears: ScribeRecognizer): Promise<void> {
  ears.start();
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

/** Moves the room on, in tenths of a second, at a given loudness. */
function room(level: number, ms: number): void {
  loudness = level;
  vi.advanceTimersByTime(ms);
}

/** How many times the microphone has been asked for this test. */
let asked = 0;

/** Whether the browser lets the audio context run. See the fake above. */
let contextResumes = true;

const SPEAKING = 0.2;
const QUIET = 0.001;

describe('hearing through the listening proxy', () => {
  it('makes no sound when it opens, which is why it exists', () => {
    // Not a detail of this class: the studio reads it to decide whether the
    // child must press «اضغط وتكلّم» before being heard, and the whole point
    // of recording our own audio is that no recognition service is started
    // and no tone is played. See `studioTurn`.
    const ears = new ScribeRecognizer(silent());
    expect(ears.chimes).toBe(false);
    ears.dispose();
  });

  const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let sent: number;

  beforeEach(() => {
    vi.useFakeTimers();
    installBrowser();
    loudness = QUIET;
    sent = 0;
    asked = 0;
    contextResumes = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        sent++;
        return new Response(JSON.stringify({ text: 'اجلس', language: 'ara' }), { status: 200 });
      }),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (globalThis as Record<string, unknown>).MediaRecorder;
    delete (globalThis as Record<string, unknown>).AudioContext;
    if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator);
  });

  it('starts listening without ever starting a recognition session', async () => {
    // The whole reason this exists: no `SpeechRecognition.start()`, so nothing
    // for Android's service to chime about.
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    expect(ears.isListening).toBe(true);
    expect(FakeRecorder.made).toHaveLength(1);
    ears.dispose();
  });

  it('wakes the audio context, or it would hear silence for ever', async () => {
    // **The fault that made the whole class deaf.** Chrome starts an
    // `AudioContext` suspended unless it was built inside a user gesture, and
    // this one cannot be — it is built after `getUserMedia` resolves. An
    // analyser on a suspended context reads silence, so every segment was
    // thrown away as silence, nothing was ever sent, and the child spoke into a
    // game that wrote nothing and answered nothing. «لا يتعرف على اجابتي ولا
    // يكتبها».
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    room(SPEAKING, 500);
    room(QUIET, 1200);
    await Promise.resolve();

    expect(sent).toBe(1);
    ears.dispose();
  });

  it('says so when the browser will not let the context run', async () => {
    // Deaf for this reason looks exactly like deaf for every other, and this is
    // the one a tap on the screen fixes. The log is the only place that can
    // tell the difference.
    contextResumes = false;
    const sink = new MemorySink();
    const ears = new ScribeRecognizer(Logger.create(LogLevel.Warn, sink));
    await listening(ears);

    room(SPEAKING, 500);
    room(QUIET, 1200);
    await Promise.resolve();

    expect(sent).toBe(0);
    expect(sink.records.some((record) => record.message.includes('audio context'))).toBe(true);
    ears.dispose();
  });

  it('does not take the microphone out from under the genie', async () => {
    // **The fault this is for.** Android hands audio focus to whoever asks
    // last, so the first `getUserMedia` of a session interrupts playback — and
    // both modes ask while the genie is still speaking: the quiz reaches
    // `waiting` under «ما هذا الحرف؟», the studio under its greeting. The first
    // line of each mode was the one nobody ever heard. Reported as «في ارسم لي
    // لا يقول المقدمة» and «دع المساعد يكمل الجمل التي يقولها».
    const ears = new ScribeRecognizer(silent());
    ears.setQuiet(true);

    ears.start();
    for (let i = 0; i < 8; i++) await Promise.resolve();

    // Nothing asked for, so nothing interrupted.
    expect(asked).toBe(0);
    expect(ears.isListening).toBe(false);

    // And the moment he stops, it opens — the deferral is paid off, not
    // dropped, or the child would have to press the chip to be heard at all.
    ears.setQuiet(false);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(asked).toBe(1);
    expect(ears.isListening).toBe(true);
    ears.dispose();
  });

  it('opens the microphone once, however many times it is asked', async () => {
    // `start()` is called again while the first permission prompt is still up —
    // a phase change, the frame-loop watchdog. A second stream would leave a
    // second audio context and a second interval running with nothing holding
    // them.
    const ears = new ScribeRecognizer(silent());
    ears.start();
    ears.start();
    ears.start();
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(asked).toBe(1);
    ears.dispose();
  });

  it('reports that it is not listening while the genie has the room', async () => {
    // The chip on screen is the child's answer to «when do I talk», and through
    // the genie's own line the honest answer is «not yet»: the level watcher
    // refuses to mark speech while quiet, so anything said into this window is
    // thrown away. Saying «قل الحرف بصوتك» over the top of him invited an
    // answer that could not be heard.
    const ears = new ScribeRecognizer(silent());
    const states: boolean[] = [];
    ears.onStateChange((listening) => states.push(listening));
    await listening(ears);
    expect(ears.isListening).toBe(true);

    ears.setQuiet(true);
    expect(ears.isListening).toBe(false);

    ears.setQuiet(false);
    expect(ears.isListening).toBe(true);

    // And the HUD was told each time, not left to poll.
    expect(states).toEqual([true, false, true]);
    ears.dispose();
  });

  it('lets a child pause in the middle of a sentence', async () => {
    // «ارسم لي…» ‹thinks› «نجمة». Chrome ends the sentence in that gap and
    // throws the second half away. Four tenths of a second is a short think.
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    room(SPEAKING, 500);
    room(QUIET, 400);
    room(SPEAKING, 500);

    expect(sent).toBe(0);
    expect(FakeRecorder.made[0]?.state).toBe('recording');
    ears.dispose();
  });

  it('tells the proxy which language the lesson is in', async () => {
    // **The proxy pins Arabic**, because guessing a language from one spoken
    // word is a coin toss — a half-second clip of «جرب» was detected as Hindi
    // and transcribed in Devanagari. But the English alphabet is answered in
    // English, and that clip sent to an Arabic-pinned service comes back as
    // Arabic letters spelling the sound. The locale this class is built with is
    // the fact that settles it, and it was kept here and never sent.
    const urls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        urls.push(String(url));
        return new Response(JSON.stringify({ text: 'jay' }), { status: 200 });
      }),
    );

    const ears = new ScribeRecognizer(silent(), { locale: 'en-US' });
    await listening(ears);
    room(SPEAKING, 600);
    room(QUIET, 1000);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    // The primary subtag only: the region is not something the service wants.
    expect(urls[0], 'the English lesson was transcribed as Arabic').toContain('lang=en');
    ears.dispose();
  });

  it('reads an English lesson in both languages, and shows the Arabic', async () => {
    // Reported as «كأنه يقرأ كلامي العربي ويفرغه إنجليزي». Measured on the live
    // service: «راء» sent as English came back as «Carrefour?».
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const text = String(url).includes('lang=en') ? 'Carrefour?' : 'راء';
        return new Response(JSON.stringify({ text }), { status: 200 });
      }),
    );
    const ears = new ScribeRecognizer(silent(), { locale: 'en-US', secondLocale: 'ar-SA' });
    const heard: SpeechResult[] = [];
    ears.onResult((result) => heard.push(result));
    await listening(ears);
    room(SPEAKING, 600);
    room(QUIET, 1000);
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 20; i++) await Promise.resolve();

    expect(heard).toHaveLength(1);
    expect(heard[0]?.transcript).toBe('راء');
    // English is still judged first: it is an English letter being asked about.
    expect(heard[0]?.alternatives).toEqual(['Carrefour?', 'راء']);
    ears.dispose();
  });

  it('is not deafened by a room that never goes quiet', async () => {
    const FAN = 0.02;
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    // The fan alone passes the bar for speech, so no pause ever came and the
    // segment was never sent. It is sent at the limit now, once.
    room(FAN, 8_000);
    expect(sent).toBe(1);

    // And having measured the room, it stops paying to transcribe it...
    room(FAN, 30_000);
    expect(sent).toBe(1);

    // ...while a child talking over it is heard, pause and all.
    room(SPEAKING, 600);
    room(FAN, 1000);
    expect(sent).toBe(2);
    ears.dispose();
  });

  it('sends the sentence once the child has plainly finished', async () => {
    const ears = new ScribeRecognizer(silent());
    const heard: SpeechResult[] = [];
    ears.onResult((result) => heard.push(result));
    await listening(ears);

    room(SPEAKING, 600);
    room(QUIET, 1000);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(sent).toBe(1);
    expect(heard[0]?.transcript).toBe('اجلس');
    // One reading, not five — and the one is not competing with four ordinary
    // words that answer nothing, which is Chrome's failure mode.
    expect(heard[0]?.alternatives).toEqual(['اجلس']);
    ears.dispose();
  });

  it('keeps listening after a sentence, with no gap to speak into', async () => {
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    room(SPEAKING, 600);
    room(QUIET, 1000);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(ears.isListening).toBe(true);
    expect(FakeRecorder.made.length).toBeGreaterThan(1);
    expect(FakeRecorder.made.at(-1)?.state).toBe('recording');
    ears.dispose();
  });

  it('sends nothing at all for a quiet room', async () => {
    // A child who says nothing costs nothing. On the browser's recogniser this
    // same minute is a line of listening tones.
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    room(QUIET, 30_000);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(sent).toBe(0);
    ears.dispose();
  });

  it('does not pay to transcribe the silence before a word', async () => {
    // The recorder runs continuously, so a segment holds every second since the
    // last one ended. A child who sits quietly and then answers would send all
    // of that quiet to be transcribed — about three credits a second, measured
    // on a real account, which is a whole answer's worth of quota per second of
    // nothing. Rotating while the room is quiet keeps the clip near the length
    // of what was said.
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    room(QUIET, 10_000);
    const rotations = FakeRecorder.made.length;
    room(SPEAKING, 600);
    room(QUIET, 1000);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    // Several short silent segments were dropped, not one long one sent.
    expect(rotations).toBeGreaterThan(2);
    expect(sent).toBe(1);
    ears.dispose();
  });

  it('does not transcribe the genie talking over itself', async () => {
    // It would come back as a sentence the child never said, and the matcher
    // would try to obey it — «جرّب أن تقول: اجلس» sitting the dog down by itself.
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    ears.setQuiet(true);
    // The genie's line, then the gap after it. The gap matters: without it the
    // segment simply never closes, and the test would pass for the wrong
    // reason — which is how an earlier version of it did.
    room(SPEAKING, 2000);
    room(QUIET, 1200);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(sent).toBe(0);
    ears.dispose();
  });

  it('listens again as soon as the genie stops', async () => {
    const ears = new ScribeRecognizer(silent());
    await listening(ears);

    ears.setQuiet(true);
    ears.setQuiet(false);
    room(SPEAKING, 600);
    room(QUIET, 1000);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(sent).toBe(1);
    ears.dispose();
  });

  it('says this path cannot work when the key is missing or refused', async () => {
    // 503, 401 and 402 are a missing key, a wrong key and a plan that cannot
    // transcribe. None is worth retrying, and the caller keeps the browser's
    // recogniser instead of listening into a service that will not answer.
    for (const status of [503, 401, 402]) {
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'no' }), { status })));
      const ears = new ScribeRecognizer(silent());
      const errors: SpeechError[] = [];
      ears.onError((error) => errors.push(error));
      await listening(ears);

      room(SPEAKING, 600);
      room(QUIET, 1000);
      for (let i = 0; i < 8; i++) await Promise.resolve();

      expect(errors.map((error) => error.code)).toContain(SpeechErrorCode.NotSupported);
      ears.dispose();
    }
  });

  it('reports a dead network rather than going quietly deaf', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    const ears = new ScribeRecognizer(silent());
    const errors: SpeechError[] = [];
    ears.onError((error) => errors.push(error));
    await listening(ears);

    room(SPEAKING, 600);
    room(QUIET, 1000);
    for (let i = 0; i < 8; i++) await Promise.resolve();

    expect(errors.map((error) => error.code)).toContain(SpeechErrorCode.Network);
    ears.dispose();
  });

  it('reports a refused microphone, which used to look like a quiet child', async () => {
    (globalThis as { navigator?: unknown }).navigator = {
      mediaDevices: { getUserMedia: vi.fn(async () => Promise.reject(new Error('NotAllowed'))) },
    };
    const ears = new ScribeRecognizer(silent());
    const errors: SpeechError[] = [];
    ears.onError((error) => errors.push(error));
    await listening(ears);

    expect(errors.map((error) => error.code)).toContain(SpeechErrorCode.PermissionDenied);
    ears.dispose();
  });
});
