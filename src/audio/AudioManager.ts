import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';

interface WebAudioWindow {
  AudioContext?: typeof AudioContext;
  webkitAudioContext?: typeof AudioContext;
}

export interface PlayOptions {
  /** 0..1, multiplied by the master volume. */
  readonly volume?: number;
  /** Randomised playback rate, so a repeated sound never sounds mechanical. */
  readonly pitchVariation?: number;
  /**
   * Route the sound through an analyser so its loudness can be read while it
   * plays — used to drive the dog's jaw from the bark itself.
   */
  readonly analyse?: boolean;
  /**
   * Start this many seconds from now. Scheduled on the audio clock rather than
   * with `setTimeout`, so the gap between two barks is sample-accurate instead
   * of at the mercy of the frame rate.
   */
  readonly delaySeconds?: number;
}

/**
 * A sound that is currently playing. Reading `level` measures the *actual*
 * waveform, which is what keeps a mouth movement in sync with the sound instead
 * of merely near it.
 */
/** How late a sound's own `ended` may be before it is taken as lost. */
const LATE_MS = 1000;

export interface Playback {
  /** Loudness right now, roughly 0..1. Always 0 without `analyse: true`. */
  readonly level: number;
  readonly finished: boolean;
}

class AnalysedPlayback implements Playback {
  private ended = false;
  private readonly samples: Uint8Array<ArrayBuffer>;

  constructor(
    private readonly analyser: AnalyserNode | undefined,
    /** When, on the page's clock, it must be over whatever anybody reported. */
    private readonly overBy: number,
  ) {
    // Allocated once: reading the envelope every frame must not create garbage.
    this.samples = new Uint8Array(new ArrayBuffer(analyser?.fftSize ?? 0));
  }

  markEnded(): void {
    this.ended = true;
  }

  /**
   * Over when the source says so, or when it could not still be playing.
   *
   * A phone call suspends the audio under a sound that has started, and its
   * `ended` event then never comes. Whoever is waiting on it — the dog ignores
   * the room while it barks — would wait for the rest of the session.
   */
  get finished(): boolean {
    return this.ended || performance.now() > this.overBy;
  }

  get level(): number {
    if (!this.analyser || this.ended) return 0;
    this.analyser.getByteTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) {
      const centred = (sample - 128) / 128;
      sum += centred * centred;
    }
    return Math.sqrt(sum / this.samples.length);
  }
}

/**
 * Game sound effects: barks, praise, UI feedback.
 *
 * Deliberately separate from the music analysis of phases 12-13 — this one only
 * *plays* audio, that one only *listens*. Both sit behind their own interface so
 * neither ends up inside an animal class.
 *
 * Two browser realities are handled here so nothing else has to think about them:
 *
 *  - **Autoplay policy.** An `AudioContext` starts suspended until a user
 *    gesture resumes it. `unlock()` must therefore be called from inside a click
 *    or touch handler; every play before that is silently dropped rather than
 *    throwing.
 *  - **Missing or broken audio.** No Web Audio support, a failed download or an
 *    undecodable file all degrade to silence plus a log line. A dog that cannot
 *    bark is a small disappointment; a crash is not.
 */
export class AudioManager implements Disposable {
  private readonly logger: Logger;
  private context: AudioContext | undefined;
  private master: GainNode | undefined;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer | undefined>>();
  private readonly failed = new Set<string>();

  constructor(
    logger: Logger,
    private readonly masterVolume = 0.8,
  ) {
    this.logger = logger.child('AudioManager');
  }

  get isSupported(): boolean {
    const win = window as unknown as WebAudioWindow;
    return Boolean(win.AudioContext ?? win.webkitAudioContext);
  }

  get isReady(): boolean {
    return this.context?.state === 'running';
  }

  /** Call from inside a user gesture (a button handler) before any playback. */
  unlock(): void {
    const context = this.ensureContext();
    if (!context) return;
    if (context.state === 'suspended') {
      void context.resume().catch((error: unknown) => this.logger.warn('resume failed', error));
    }
  }

  /** Downloads and decodes ahead of time so the first bark is not late. */
  async preload(paths: readonly string[]): Promise<void> {
    await Promise.all(paths.map((path) => this.load(path)));
  }

  /**
   * Fire-and-forget playback. Returns `undefined` when the sound could not be
   * played, which callers may use for feedback but never have to handle.
   */
  play(path: string, options: PlayOptions = {}): Playback | undefined {
    const context = this.ensureContext();
    const buffer = this.buffers.get(path);
    if (!context || !this.master || !buffer) {
      // Not loaded yet: fetch it so the next attempt succeeds.
      if (context && !this.failed.has(path)) void this.load(path);
      return undefined;
    }
    if (context.state !== 'running') {
      this.logger.debug('audio context is not running; sound skipped');
      return undefined;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;

    const variation = options.pitchVariation ?? 0;
    if (variation > 0) {
      source.playbackRate.value = 1 + (Math.random() * 2 - 1) * variation;
    }

    const gain = context.createGain();
    gain.gain.value = options.volume ?? 1;

    let analyser: AnalyserNode | undefined;
    if (options.analyse) {
      analyser = context.createAnalyser();
      // Small window: we want a responsive envelope, not spectral detail.
      analyser.fftSize = 256;
      source.connect(analyser);
      analyser.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(this.master);

    const delay = Math.max(options.delaySeconds ?? 0, 0);
    const seconds = delay + buffer.duration / source.playbackRate.value;
    const playback = new AnalysedPlayback(analyser, performance.now() + seconds * 1000 + LATE_MS);
    source.start(context.currentTime + delay);
    source.onended = () => {
      playback.markEnded();
      source.disconnect();
      analyser?.disconnect();
      gain.disconnect();
    };
    return playback;
  }

  dispose(): void {
    this.buffers.clear();
    this.pending.clear();
    void this.context?.close().catch(() => undefined);
    this.context = undefined;
    this.master = undefined;
  }

  private ensureContext(): AudioContext | undefined {
    if (this.context) return this.context;

    const win = window as unknown as WebAudioWindow;
    const Constructor = win.AudioContext ?? win.webkitAudioContext;
    if (!Constructor) {
      this.logger.warn('Web Audio is not supported; the game runs silently');
      return undefined;
    }

    this.context = new Constructor();
    this.master = this.context.createGain();
    this.master.gain.value = this.masterVolume;
    this.master.connect(this.context.destination);
    return this.context;
  }

  private async load(path: string): Promise<AudioBuffer | undefined> {
    if (this.buffers.has(path)) return this.buffers.get(path);
    if (this.failed.has(path)) return undefined;
    const inFlight = this.pending.get(path);
    if (inFlight) return inFlight;

    const context = this.ensureContext();
    if (!context) return undefined;

    const request = (async (): Promise<AudioBuffer | undefined> => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}${path}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        this.buffers.set(path, buffer);
        this.logger.debug(`loaded ${path}`, { seconds: buffer.duration.toFixed(2) });
        return buffer;
      } catch (error) {
        this.failed.add(path);
        this.logger.warn(`could not load ${path}`, error);
        return undefined;
      } finally {
        this.pending.delete(path);
      }
    })();

    this.pending.set(path, request);
    return request;
  }
}
