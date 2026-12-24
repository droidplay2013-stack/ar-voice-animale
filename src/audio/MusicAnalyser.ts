import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';

/**
 * Listens to the music the party is dancing to.
 *
 * Plays one track and reports, every frame, what the sound is doing: how much
 * bass, how much treble, how much of it there is altogether, and whether a beat
 * just landed. Everything visual in the party reads from this and nothing else.
 *
 * The maths here is carried over from the `Music_Effects-gpt` project rather
 * than reinvented, because three parts of it are tuned rather than obvious and
 * each fixes a specific way a naive analyser looks wrong:
 *
 *  - **Auto-gain.** A loud track pins every bar at full and the visuals stop
 *    moving. The normaliser tracks the running peak and pulls the gain down as
 *    it approaches saturation, so the spectrum keeps filling and emptying.
 *  - **Asymmetric smoothing.** Attack is fast and decay is slow, which is how
 *    hearing works: a hit arrives instantly and fades. Symmetric smoothing makes
 *    everything mushy, none makes everything jitter.
 *  - **Onset detection**, not a threshold. A beat is energy *above its own
 *    moving average* with the bass rising, so it survives a quiet passage and a
 *    loud one without being retuned.
 */

/** Bins, at fftSize 1024, are about 43 Hz apart at 44.1 kHz. */
const BASS_END = 40;
const MID_END = 120;
const HIGH_END = 300;

/**
 * The microphone's own numbers, in the analyser's 0 to 255.
 *
 * A track is silent between its notes and a room never is: its hiss alone fills
 * a third of the scale. So each band learns the quietest it has been, and only
 * what stands well over that is music. The quiet is learned upwards slowly, or a
 * long song would teach it that songs are quiet.
 */
const ROOM_AT_MOST = 80;
const ROOM_FALLS = 6;
const ROOM_RISES = 5;
const OVER_ROOM = 42;
const LIVE_GAIN = 1.8;

export interface MusicPulse {
  /** From the microphone, where silence between two phrases is not the end. */
  readonly live: boolean;
  readonly bass: number;
  readonly mid: number;
  readonly high: number;
  /** The three bands averaged: "how much music is happening". */
  readonly energy: number;
  /** 1 the instant a beat lands, decaying fast. */
  readonly beat: number;
  /** The loudest single bass bin, for anything that should punch. */
  readonly bassPeak: number;
  /** Bass before smoothing, for anything that must react instantly. */
  readonly bassRaw: number;
  /** The smoothed spectrum, for bars and rings. */
  readonly frequency: Uint8Array;
  readonly peakHz: number;
}

export class MusicAnalyser implements Disposable {
  private readonly logger: Logger;
  private context: AudioContext | undefined;
  private element: HTMLAudioElement | undefined;
  private analyser: AnalyserNode | undefined;
  private source: MediaElementAudioSourceNode | undefined;

  private microphone: AnalyserNode | undefined;
  private stream: MediaStream | undefined;
  private streamSource: MediaStreamAudioSourceNode | undefined;
  /** Grows with every request, so a late microphone knows it is unwanted. */
  private request = 0;
  private room = new Float32Array(0);

  private data = new Uint8Array(0);
  private smooth = new Float32Array(0);
  private published = new Uint8Array(0);

  private lastTime: number | undefined;
  private normPeak = 0;
  private energyAvg = 0;
  private previousBass = 0;
  private binHz = 0;

  private readonly pulse = {
    live: false,
    bass: 0,
    mid: 0,
    high: 0,
    energy: 0,
    beat: 0,
    bassPeak: 0,
    bassRaw: 0,
    frequency: new Uint8Array(0),
    peakHz: 0,
  };

  constructor(logger: Logger) {
    this.logger = logger.child('MusicAnalyser');
  }

  get isPlaying(): boolean {
    return (
      this.isListening ||
      (this.element !== undefined && !this.element.paused && !this.element.ended)
    );
  }

  /** Whether the sound is the microphone's rather than a track's. */
  get isListening(): boolean {
    return this.stream !== undefined;
  }

  /** What is loaded right now, so the HUD can say so. */
  get track(): string | undefined {
    return this.element?.src.split('/').pop();
  }

  /**
   * Starts a track. **Call from inside a user gesture**, like everything else
   * that makes sound: the `AudioContext` starts suspended otherwise.
   */
  async play(url: string): Promise<boolean> {
    this.stopListening();
    try {
      this.ensureGraph();
      const element = this.element;
      if (!element) return false;

      if (!element.src.endsWith(url)) {
        element.src = url;
        element.load();
      }
      await this.context?.resume();
      await element.play();
      return true;
    } catch (error) {
      // A refused autoplay or a missing file both end the same way: no music,
      // and a party that is still a party — the genie dances to silence.
      this.logger.info('the music could not start', error);
      return false;
    }
  }

  /**
   * Dances to whatever the microphone hears: a child singing, a clap, a song on
   * another device. **Call from inside a user gesture**, like `play`.
   *
   * Undefined when something else was asked for before the microphone answered.
   */
  async listen(): Promise<boolean | undefined> {
    if (this.isListening) return true;
    this.pause();
    const mine = this.request;
    try {
      this.ensureGraph();
      const context = this.context;
      const microphone = this.microphone;
      if (!context || !microphone || !navigator.mediaDevices?.getUserMedia) return false;
      void context.resume();
      const stream = await navigator.mediaDevices.getUserMedia({
        // Each of these is built to remove music from a voice.
        audio: { autoGainControl: false, noiseSuppression: false, echoCancellation: false },
      });
      if (mine !== this.request) {
        for (const track of stream.getTracks()) track.stop();
        return undefined;
      }
      this.stream = stream;
      this.streamSource = context.createMediaStreamSource(stream);
      // To the analyser and no further: out of the speaker it would howl.
      this.streamSource.connect(microphone);
      this.room.fill(ROOM_AT_MOST);
      this.smooth.fill(0);
      this.normPeak = 0;
      return true;
    } catch (error) {
      this.logger.info('no microphone for the party', error);
      return mine === this.request ? false : undefined;
    }
  }

  private stopListening(): void {
    this.request += 1;
    this.streamSource?.disconnect();
    this.streamSource = undefined;
    // Let go of, not muted: the phone shows a light while it is held.
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = undefined;
  }

  pause(): void {
    this.stopListening();
    this.element?.pause();
  }

  /**
   * Reads the sound for this frame.
   *
   * Returns the same object every time rather than a fresh one: this runs at
   * sixty frames a second and a new object per frame is sixty allocations a
   * second for the collector to clean up during the one part of the game that
   * most needs a steady frame rate.
   *
   * `deaf` while the genie himself is speaking: the microphone hears him, and
   * what it last heard stands until he has finished.
   */
  read(deaf = false): MusicPulse {
    const live = this.isListening;
    this.pulse.live = live;
    const analyser = live ? this.microphone : this.analyser;
    if (!analyser) return this.pulse;
    if (live && deaf) {
      this.pulse.beat = 0;
      return this.pulse;
    }

    const now = performance.now() * 0.001;
    // Clamped: a backgrounded tab or a stalled session would otherwise hand the
    // smoothing a delta of several seconds and snap everything to full.
    const delta = Math.max(0.0001, Math.min(0.1, this.lastTime ? now - this.lastTime : 0.016));
    this.lastTime = now;

    analyser.getByteFrequencyData(this.data);
    const length = this.data.length;
    if (live) this.leaveOutTheRoom(delta);

    let rawPeak = 0;
    let peakIndex = 0;
    for (let i = 0; i < length; i++) {
      const value = this.data[i] as number;
      if (value > rawPeak) {
        rawPeak = value;
        peakIndex = i;
      }
    }
    this.pulse.peakHz = Math.round(peakIndex * this.binHz);

    // The gain falls quickly towards a loud passage and returns slowly, so a
    // single cymbal does not flatten the next ten seconds.
    const rising = rawPeak > this.normPeak;
    this.normPeak += (rawPeak - this.normPeak) * (1 - Math.exp((rising ? -8 : -2.2) * delta));
    const gain = Math.min(1, 210 / Math.max(this.normPeak, 210));

    const spectrumK = 1 - Math.exp(-11.9 * delta);
    let bass = 0;
    let mid = 0;
    let high = 0;
    let peak = 0;

    // One pass over the spectrum doing all four jobs. Four passes over the same
    // array every frame is the kind of thing that only shows up on a phone.
    for (let i = 0; i < length; i++) {
      const value =
        (this.smooth[i] as number) +
        ((this.data[i] as number) * gain - (this.smooth[i] as number)) * spectrumK;
      this.smooth[i] = value;
      this.published[i] = value;

      if (i < BASS_END) {
        bass += value;
        if (value > peak) peak = value;
      } else if (i < MID_END) {
        mid += value;
      } else if (i < HIGH_END) {
        high += value;
      }
    }

    bass /= BASS_END * 255;
    mid /= (MID_END - BASS_END) * 255;
    high /= (HIGH_END - MID_END) * 255;
    peak /= 255;

    this.pulse.bassRaw = bass;

    const attack = 1 - Math.exp(-47.8 * delta);
    const decay = 1 - Math.exp(-6.3 * delta);
    this.pulse.bass += (bass - this.pulse.bass) * (bass >= this.pulse.bass ? attack : decay);
    this.pulse.mid += (mid - this.pulse.mid) * (mid >= this.pulse.mid ? attack : decay);
    this.pulse.high += (high - this.pulse.high) * (high >= this.pulse.high ? attack : decay);
    this.pulse.bassPeak +=
      (peak - this.pulse.bassPeak) * (peak >= this.pulse.bassPeak ? attack : decay);
    this.pulse.energy = (this.pulse.bass + this.pulse.mid + this.pulse.high) / 3;

    // A beat is energy above its *own* moving average with the bass climbing,
    // which is why it needs no per-track tuning: the bar moves with the music.
    this.energyAvg += (this.pulse.energy - this.energyAvg) * (1 - Math.exp(-5 * delta));
    const threshold = Math.max(this.energyAvg * 1.4, 0.04);
    if (
      this.pulse.energy > threshold &&
      this.pulse.bass > 0.1 &&
      this.pulse.bass > this.previousBass * 1.08
    ) {
      this.pulse.beat = 1;
    } else {
      this.pulse.beat *= Math.exp(-7.65 * delta);
    }
    this.previousBass = this.pulse.bass;

    return this.pulse;
  }

  /** Takes each band's own quiet out of it. See `ROOM_AT_MOST`. */
  private leaveOutTheRoom(delta: number): void {
    const falls = 1 - Math.exp(-ROOM_FALLS * delta);
    for (let i = 0; i < this.data.length; i++) {
      const heard = this.data[i] as number;
      const room = this.room[i] as number;
      this.room[i] = heard < room ? room + (heard - room) * falls : room + ROOM_RISES * delta;
      this.data[i] = Math.min(255, Math.max(0, heard - room - OVER_ROOM) * LIVE_GAIN);
    }
  }

  dispose(): void {
    this.pause();
    this.microphone = undefined;
    this.source?.disconnect();
    this.analyser?.disconnect();
    void this.context?.close().catch(() => undefined);
    this.context = undefined;
    this.element = undefined;
    this.analyser = undefined;
    this.source = undefined;
  }

  /** Built on first use: an `AudioContext` before a gesture starts suspended. */
  private ensureGraph(): void {
    if (this.analyser) return;

    const Ctor = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) {
      this.logger.info('no Web Audio here; the party runs without a beat');
      return;
    }

    this.context = new Ctor();
    this.element = new Audio();
    this.element.crossOrigin = 'anonymous';
    this.element.loop = true;

    this.analyser = this.context.createAnalyser();
    this.analyser.fftSize = 1024;
    // The analyser does its own smoothing on top of ours; leaving it at the
    // default would smooth twice and blunt every onset.
    this.analyser.smoothingTimeConstant = 0;

    this.source = this.context.createMediaElementSource(this.element);
    this.source.connect(this.analyser);
    this.analyser.connect(this.context.destination);

    this.microphone = this.context.createAnalyser();
    this.microphone.fftSize = this.analyser.fftSize;
    this.microphone.smoothingTimeConstant = 0;

    const bins = this.analyser.frequencyBinCount;
    this.room = new Float32Array(bins);
    this.data = new Uint8Array(new ArrayBuffer(bins));
    this.smooth = new Float32Array(bins);
    this.published = new Uint8Array(new ArrayBuffer(bins));
    (this.pulse as { frequency: Uint8Array }).frequency = this.published;
    this.binHz = this.context.sampleRate / this.analyser.fftSize;
  }
}
