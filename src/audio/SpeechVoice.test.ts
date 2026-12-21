import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechVoice } from './SpeechVoice';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

interface FakeUtterance {
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  lang: string;
  voice: unknown;
  rate: number;
  pitch: number;
}

function installSpeech(voices: { lang: string }[]) {
  const spoken: FakeUtterance[] = [];
  vi.stubGlobal('SpeechSynthesisUtterance', function fake(this: FakeUtterance) {
    this.onstart = null;
    this.onend = null;
    this.onerror = null;
    this.lang = '';
    this.voice = null;
    this.rate = 1;
    this.pitch = 1;
  });
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => voices,
    speak: vi.fn((utterance: FakeUtterance) => spoken.push(utterance)),
    cancel: vi.fn(),
  });
  // `isSupported` checks the window, which jsdom shares with globalThis here.
  (window as unknown as { speechSynthesis: unknown }).speechSynthesis = globalThis.speechSynthesis;
  return spoken;
}

describe('SpeechVoice', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as unknown as { speechSynthesis?: unknown }).speechSynthesis;
  });

  it('announces the end of a line that was cut short', () => {
    // **The bug that made the game deaf.** A line that is cancelled fired
    // `onStart` and then nothing at all: the three tiers signal their end
    // through a clip's `onended`, an utterance's `onend` and a timer, and
    // `cancel()` tears all three down.
    //
    // It survived everywhere but one place. `VoiceAnswering.setTalking` shuts
    // the microphone while the guide speaks, and the browser's recogniser has
    // no way back from shut — no tick, no retry, and the chip is deliberately
    // held back to save a tone. So a cancelled last line left the on-device
    // engine deaf for the rest of the session while the server-side one healed
    // itself: «عند وضع التعرف على الكلام محلياً لا يعمل في بعض الفقرات».
    installSpeech([]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA');
    const started = vi.fn();
    const ended = vi.fn();

    voice.speak('ما هذا الحرف؟', { onStart: started, onEnd: ended });
    expect(started).toHaveBeenCalledTimes(1);
    expect(ended, 'it ended before it was cancelled').not.toHaveBeenCalled();

    voice.cancel();

    expect(ended, 'the line was cut short and nobody was told').toHaveBeenCalledTimes(1);
  });

  it('ends a line exactly once, however it ends', () => {
    // Two endings for one line would reopen the microphone in the middle of the
    // next sentence, which is the same fault in the opposite direction.
    installSpeech([]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA');
    const ended = vi.fn();

    voice.speak('مرحباً', { onEnd: ended });
    vi.advanceTimersByTime(5000); // the silent line runs its course
    expect(ended).toHaveBeenCalledTimes(1);

    voice.cancel();
    voice.cancel();

    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('pays out the old line before starting the new one', () => {
    // So that anything held open across a line boundary closes and reopens,
    // rather than being switched on twice and never off.
    installSpeech([]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA');
    const order: string[] = [];

    voice.speak('السطر الأول', { onEnd: () => order.push('first ended') });
    voice.speak('السطر الثاني', { onStart: () => order.push('second started') });

    expect(order).toEqual(['first ended', 'second started']);
  });

  it('drops the pending ending when the whole voice goes away', () => {
    // A teardown must not call back into the session being torn down.
    installSpeech([]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA');
    const ended = vi.fn();

    voice.speak('مرحباً', { onEnd: ended });
    voice.dispose();

    expect(ended).not.toHaveBeenCalled();
  });

  it('speaks with an Arabic voice when the device has one and it is allowed', () => {
    const spoken = installSpeech([{ lang: 'en-US' }, { lang: 'ar-SA' }]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA', true);

    voice.speak('مرحباً');

    expect(spoken).toHaveLength(1);
    expect(spoken[0]?.lang).toBe('ar-SA');
    expect(spoken[0]?.voice).toEqual({ lang: 'ar-SA' });
  });

  it('stays silent rather than using the device voice by default', () => {
    const spoken = installSpeech([{ lang: 'ar-SA' }]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA');
    const onStart = vi.fn();
    const onEnd = vi.fn();

    voice.speak('جملة ابتكرها النموذج ولا تسجيل لها', { onStart, onEnd });

    // A line with no recording is read on screen in silence. The device's own
    // Arabic voice is missing on most Android phones and sounds like an adult
    // reading a form on the rest — worse for a genie than saying nothing. The
    // mouth still moves and the sequence still advances.
    expect(spoken).toHaveLength(0);
    expect(onStart).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(4000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('accepts any Arabic region when the exact locale is missing', () => {
    installSpeech([{ lang: 'ar-EG' }]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA');

    expect(voice.hasVoice).toBe(true);
  });

  it('reports the callbacks the guide uses to move its mouth', () => {
    const spoken = installSpeech([{ lang: 'ar-SA' }]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA', true);
    const onStart = vi.fn();
    const onEnd = vi.fn();

    voice.speak('مرحباً', { onStart, onEnd });
    spoken[0]?.onstart?.();
    spoken[0]?.onend?.();

    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('still times the line out on a device with no Arabic voice', () => {
    installSpeech([{ lang: 'en-US' }]);
    const voice = new SpeechVoice(silentLogger(), 'ar-SA');
    const onStart = vi.fn();
    const onEnd = vi.fn();

    // Deliberately a line no mode says, so it can never have a recording. The
    // sentence here used to be 'ما هذا الحرف؟', which was arbitrary when it was
    // written and later became a real line in the English quiz — at which point
    // this test started exercising the clip path and quietly stopped testing
    // what it is named after.
    // Short as well as unrecorded: the silent fallback runs for a time derived
    // from the line's length, so a long sentence outlives the clock this test
    // advances and the failure looks like a broken timer rather than a long line.
    voice.speak('لا تسجيل لهذا', { onStart, onEnd });

    // The mouth starts moving immediately and stops after a plausible reading time.
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('works with no speech synthesis at all', () => {
    const voice = new SpeechVoice(silentLogger());
    const onEnd = vi.fn();

    expect(voice.isSupported).toBe(false);
    expect(() => voice.speak('مرحباً', { onEnd })).not.toThrow();
    vi.advanceTimersByTime(3000);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('does not let a cancelled silent line come back later', () => {
    // **This asserted `not.toHaveBeenCalled()` and was the bug.** The intent
    // was right — a timer from a line that is over must not fire into the next
    // one — but «never» was the wrong way to get it, because `onEnd` is also
    // how the game learns the guide stopped talking, and a listener that is
    // never told holds the microphone shut for ever. The end is paid out at the
    // cancel instead, which is both when it actually happened and early enough
    // to be of use.
    const voice = new SpeechVoice(silentLogger());
    const onEnd = vi.fn();

    voice.speak('مرحباً', { onEnd });
    voice.cancel();
    expect(onEnd).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);

    expect(onEnd, 'the cleared timer fired anyway').toHaveBeenCalledTimes(1);
  });

  it('replaces the previous line instead of overlapping it', () => {
    // Same correction as above: the first line ends as the second begins, and
    // its own timer never arrives on top of the second.
    const voice = new SpeechVoice(silentLogger());
    const first = vi.fn();

    voice.speak('الأولى', { onEnd: first });
    voice.speak('الثانية');
    expect(first).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);

    expect(first, 'the first line ended twice').toHaveBeenCalledTimes(1);
  });
});
