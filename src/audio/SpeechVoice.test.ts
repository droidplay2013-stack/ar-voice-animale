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

  it('drops a pending silent line when cancelled', () => {
    const voice = new SpeechVoice(silentLogger());
    const onEnd = vi.fn();

    voice.speak('مرحباً', { onEnd });
    voice.cancel();
    vi.advanceTimersByTime(5000);

    expect(onEnd).not.toHaveBeenCalled();
  });

  it('replaces the previous line instead of overlapping it', () => {
    const voice = new SpeechVoice(silentLogger());
    const first = vi.fn();

    voice.speak('الأولى', { onEnd: first });
    voice.speak('الثانية');
    vi.advanceTimersByTime(5000);

    expect(first).not.toHaveBeenCalled();
  });
});
