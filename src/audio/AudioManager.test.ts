import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from './AudioManager';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** jsdom ships no Web Audio, so the parts we rely on are stubbed here. */
function installFakeAudio(state: AudioContextState = 'running') {
  const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
  const source = {
    buffer: null as AudioBuffer | null,
    playbackRate: { value: 1 },
    connect: vi.fn(() => gain),
    disconnect: vi.fn(),
    start: vi.fn(),
    onended: null,
  };
  const analyser = {
    fftSize: 0,
    connect: vi.fn(),
    disconnect: vi.fn(),
    // A steady half-amplitude wave, so RMS is a predictable non-zero value.
    getByteTimeDomainData: vi.fn((array: Uint8Array) => array.fill(192)),
  };
  const context = {
    state,
    currentTime: 0,
    createGain: vi.fn(() => gain),
    createAnalyser: vi.fn(() => analyser),
    createBufferSource: vi.fn(() => source),
    decodeAudioData: vi.fn(async () => ({ duration: 0.5 }) as AudioBuffer),
    resume: vi.fn(async () => {
      context.state = 'running';
    }),
    close: vi.fn(async () => undefined),
    destination: {},
  };
  // A regular function, not an arrow: the manager calls `new AudioContext()`.
  vi.stubGlobal(
    'AudioContext',
    vi.fn(function fakeAudioContext() {
      return context;
    }),
  );
  return { context, source, gain, analyser };
}

describe('AudioManager', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })),
    );
  });

  it('reports Web Audio support from the environment', () => {
    installFakeAudio();
    expect(new AudioManager(silentLogger()).isSupported).toBe(true);
  });

  it('resumes a suspended context on unlock, as the autoplay policy demands', async () => {
    const { context } = installFakeAudio('suspended');
    const audio = new AudioManager(silentLogger());

    audio.unlock();

    expect(context.resume).toHaveBeenCalled();
  });

  it('plays a preloaded sound', async () => {
    const { source } = installFakeAudio();
    const audio = new AudioManager(silentLogger());
    await audio.preload(['assets/bark.mp3']);

    expect(audio.play('assets/bark.mp3')).toBeDefined();
    expect(source.start).toHaveBeenCalled();
  });

  it('exposes the live loudness of an analysed sound', async () => {
    installFakeAudio();
    const audio = new AudioManager(silentLogger());
    await audio.preload(['assets/bark.mp3']);

    const playback = audio.play('assets/bark.mp3', { analyse: true });

    // 192 on a 0-255 scale is half amplitude above the 128 centre line.
    expect(playback?.level).toBeCloseTo(0.5, 2);
    expect(playback?.finished).toBe(false);
  });

  it('reports no loudness for a sound that was not analysed', async () => {
    installFakeAudio();
    const audio = new AudioManager(silentLogger());
    await audio.preload(['assets/bark.mp3']);

    expect(audio.play('assets/bark.mp3')?.level).toBe(0);
  });

  it('marks a playback finished when the source ends', async () => {
    const { source } = installFakeAudio();
    const audio = new AudioManager(silentLogger());
    await audio.preload(['assets/bark.mp3']);

    const playback = audio.play('assets/bark.mp3', { analyse: true });
    (source.onended as unknown as () => void)();

    expect(playback?.finished).toBe(true);
    expect(playback?.level).toBe(0);
  });

  it('gives up on a sound whose end is never reported', async () => {
    // A phone call suspends the audio mid-bark and `ended` never fires. The dog
    // ignores the room while it barks, so it stayed deaf from then on.
    installFakeAudio();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    try {
      const audio = new AudioManager(silentLogger());
      await audio.preload(['assets/bark.mp3']);
      const playback = audio.play('assets/bark.mp3', { analyse: true });

      clock.mockReturnValue(1000 + 500);
      expect(playback?.finished, 'cut off while it was still playing').toBe(false);
      clock.mockReturnValue(1000 + 5000);
      expect(playback?.finished).toBe(true);
    } finally {
      clock.mockRestore();
    }
  });

  it('schedules a delayed sound on the audio clock, not on the frame loop', async () => {
    const { source, context } = installFakeAudio();
    (context as unknown as { currentTime: number }).currentTime = 10;
    const audio = new AudioManager(silentLogger());
    await audio.preload(['assets/bark.mp3']);

    audio.play('assets/bark.mp3', { delaySeconds: 0.26 });

    expect(source.start).toHaveBeenCalledWith(10.26);
  });

  it('never schedules a sound in the past', async () => {
    const { source, context } = installFakeAudio();
    (context as unknown as { currentTime: number }).currentTime = 5;
    const audio = new AudioManager(silentLogger());
    await audio.preload(['assets/bark.mp3']);

    audio.play('assets/bark.mp3', { delaySeconds: -3 });

    expect(source.start).toHaveBeenCalledWith(5);
  });

  it('varies the pitch when asked, so repeats do not sound identical', async () => {
    const { source } = installFakeAudio();
    const audio = new AudioManager(silentLogger());
    await audio.preload(['assets/bark.mp3']);

    audio.play('assets/bark.mp3', { pitchVariation: 0.1 });

    expect(source.playbackRate.value).not.toBe(1);
    expect(source.playbackRate.value).toBeGreaterThan(0.89);
    expect(source.playbackRate.value).toBeLessThan(1.11);
  });

  it('returns nothing instead of throwing when a sound was never loaded', () => {
    installFakeAudio();
    const audio = new AudioManager(silentLogger());

    expect(audio.play('assets/missing.mp3')).toBeUndefined();
  });

  it('survives a failed download and does not retry it forever', async () => {
    installFakeAudio();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) })),
    );
    const audio = new AudioManager(silentLogger());

    await audio.preload(['assets/gone.mp3']);
    await audio.preload(['assets/gone.mp3']);

    expect(audio.play('assets/gone.mp3')).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('stays silent, not broken, on a browser without Web Audio', () => {
    vi.stubGlobal('AudioContext', undefined);
    const audio = new AudioManager(silentLogger());

    expect(audio.isSupported).toBe(false);
    expect(() => audio.unlock()).not.toThrow();
    expect(audio.play('assets/bark.mp3')).toBeUndefined();
  });
});
