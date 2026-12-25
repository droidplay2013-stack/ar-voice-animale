import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import {
  SpeechErrorCode,
  type SpeechError,
  type SpeechRecognizer,
  type SpeechResult,
} from './SpeechRecognizer';

/**
 * Hearing without the phone chiming: the game records its own audio and has it
 * transcribed through `api/listen.js`.
 *
 * **Why there is a second recogniser at all.** Two faults belong to Android's
 * speech service rather than to this game, and neither can be fixed from a web
 * page:
 *
 *   1. It plays a listening earcon on every `start()`. No property of the Web
 *      Speech API mutes it. Everything in `WebSpeechRecognizer` can do is ration
 *      how often it sounds — a press to talk, a budget of silent rounds, a
 *      quiet window while the genie speaks. All of that is scaffolding around
 *      a tone, not a feature a child benefits from.
 *   2. It settles an utterance on a **pause**, not on a finished sentence. A
 *      child who says «ارسم لي…» and then thinks has their sentence cut in
 *      half, and the second half is thrown away.
 *
 * Recording our own audio answers both at once. Nothing calls that service, so
 * nothing chimes; and *we* decide a sentence has ended, after a pause long
 * enough for a four-year-old to think in.
 *
 * It also removes the arbitration. Android refuses to let speech recognition
 * and `getUserMedia` hold the microphone together, which is where most of this
 * game's hearing bugs came from — a mode that listened to silence for its whole
 * life with no error to show. Two `getUserMedia` streams in one page are
 * ordinary; the device is shared.
 *
 * **What it costs.** A round trip. The dog answers a beat after the child
 * stops speaking instead of nearly at once, and the answer needs a network and
 * a key. So this is never the only way the game can hear: `isSupported` is
 * false until the server says it has a key, and the caller keeps the browser's
 * own recogniser for every case where this one cannot run.
 */

/** How long a pause means the child has finished, in milliseconds. */
const SILENCE_MS = 900;

/**
 * How loud counts as speech, as RMS of the waveform.
 *
 * Deliberately low. The cost of a false positive here is a few kilobytes of
 * room tone sent for transcription; the cost of a false negative is a child
 * who spoke and was not heard, which is the fault this whole file exists to
 * fix. `MicLevel` does the richer analysis — bands, onsets, breath — for the
 * effects; this needs one question answered: is anyone talking.
 */
const SPEECH_RMS = 0.012;

/**
 * The longest a *silent* segment may run before it is rotated, in milliseconds.
 *
 * **This is the bill.** The recorder runs continuously, so a segment holds
 * every second since the last one ended — which means a child who sits quietly
 * for ten seconds and then says «اجلس» sends eleven seconds of audio to be
 * transcribed, and is charged for eleven seconds to hear one word. Measured on
 * a real account, transcription costs about three credits a second, so that
 * difference is roughly eight answers' worth of quota spent on room tone.
 *
 * Rotating while the room is quiet keeps the sent clip near the length of what
 * was actually said. Two and a half seconds is the balance: a rotation is a
 * `stop` and a `start`, and speech beginning in that gap loses its first few
 * milliseconds — a consonant, at worst. Rotating faster buys little and risks
 * that more often; rotating slower pays for silence.
 */
const MAX_SILENT_MS = 2_500;

/**
 * The longest a segment with sound in it may run before it is sent anyway.
 *
 * **Without it a noisy room is a deaf game.** A sentence ends on a pause, and
 * beside a fan or a road the level never falls far enough to be one: the
 * segment grew for ever, the child's word sat inside it, and nothing was sent.
 */
const MAX_SEGMENT_MS = 8_000;

/**
 * How far above the room's own noise a sound must stand to be speech, once the
 * room has shown that it never goes quiet, and the most that may ever ask.
 *
 * A segment that ran to the limit has measured the room: its quietest moment
 * is the noise with nobody talking over it. Raising the bar to that keeps a
 * fan from being sent for transcription eight seconds at a time, all evening.
 */
const ABOVE_THE_ROOM = 1.8;
const HIGHEST_BAR = 0.08;

/** How often the level is sampled, in milliseconds. */
const WATCH_MS = 100;

export interface ScribeOptions {
  readonly locale?: string;
  /**
   * A second language to read every clip in, beside `locale`.
   *
   * For the English lesson. The child says English letter names there, and
   * speaks Arabic for everything else — and a clip pinned to English comes back
   * with the Arabic spelled out in Latin, or as an English word that happens to
   * sound like it: «راء» was returned as «Carrefour?». Neither language is
   * right for both, so that lesson pays for two readings of a clip.
   */
  readonly secondLocale?: string;
  /** Where the proxy lives. Overridable so a test can serve its own. */
  readonly endpoint?: string;
}

export class ScribeRecognizer implements SpeechRecognizer {
  readonly locale: string;

  private readonly logger: Logger;
  private readonly endpoint: string;
  private readonly secondLocale: string | undefined;
  private readonly resultHandlers = new Set<(result: SpeechResult) => void>();
  private readonly errorHandlers = new Set<(error: SpeechError) => void>();
  private readonly stateHandlers = new Set<(listening: boolean) => void>();
  private readonly roundHandlers = new Set<(code: string) => void>();

  private stream: MediaStream | undefined;
  private context: AudioContext | undefined;
  private analyser: AnalyserNode | undefined;
  private source: MediaStreamAudioSourceNode | undefined;
  private samples = new Float32Array(0);
  private recorder: MediaRecorder | undefined;
  private watch: ReturnType<typeof setInterval> | undefined;

  private wanted = false;
  private listening = false;
  /** True while `getUserMedia` is in flight, so two calls cannot both open. */
  private opening = false;
  private quiet = false;
  private disposed = false;
  /** Whether anything has been said inside the segment being recorded. */
  private heardSpeech = false;
  private silentFor = 0;
  private segmentFor = 0;
  /** The quietest this segment has been, and the level speech must pass. */
  private quietest = Infinity;
  private bar = SPEECH_RMS;

  constructor(logger: Logger, options: ScribeOptions = {}) {
    this.logger = logger;
    this.locale = options.locale ?? 'ar-SA';
    this.endpoint = options.endpoint ?? '/api/listen';
    this.secondLocale = options.secondLocale;
  }

  /**
   * Whether this path can actually hear — asked of the server, once.
   *
   * It is a promise rather than a property because the answer is a key the
   * browser must never see. `true` only when the server says it holds one *and*
   * this browser can record at all.
   */
  static async isConfigured(endpoint = '/api/listen'): Promise<boolean> {
    if (typeof MediaRecorder === 'undefined') return false;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return false;
    try {
      const response = await fetch(endpoint, { method: 'GET' });
      if (!response.ok) return false;
      const body: unknown = await response.json();
      return (body as { ready?: boolean }).ready === true;
    } catch {
      // No proxy mounted, or no network at startup. Either way the game keeps
      // the recogniser it already has.
      return false;
    }
  }

  get isSupported(): boolean {
    return typeof MediaRecorder !== 'undefined' && Boolean(navigator?.mediaDevices?.getUserMedia);
  }

  /**
   * Silent, which is the entire reason this class exists.
   *
   * It records its own audio and sends it to the server, so no recognition
   * service is ever started and no tone is ever played. Every piece of
   * rationing the game does to save tones should switch itself off when it
   * sees this.
   */
  readonly chimes = false;

  get isListening(): boolean {
    return this.listening;
  }

  start(): void {
    if (this.disposed) return;
    this.wanted = true;
    // **Never take the microphone while the phone is talking.**
    //
    // Android hands audio focus to whoever asks for it last, and asking for a
    // capture stream interrupts playback: the first `getUserMedia` of a session
    // lands on whichever line the genie happens to be saying and cuts it dead.
    // Both modes ask at exactly the wrong moment — the quiz reaches `waiting`
    // while «ما هذا الحرف؟» is still playing, the studio while the greeting is
    // — so the first line of each was the one line nobody ever heard. Reported
    // as «لا يقول المقدمة» and «دع المساعد يكمل الجمل التي يقولها».
    //
    // Only deferred, never dropped: `setQuiet(false)` opens it the moment the
    // line ends, which is a fraction of a second later and costs nothing,
    // because this recogniser makes no sound when it opens.
    if (this.quiet) return;
    if (this.stream) {
      this.beginSegment();
      return;
    }
    void this.open();
  }

  /**
   * Hold back while the phone itself is talking.
   *
   * Nothing here chimes, so this is not about tones any more — it is about not
   * transcribing the genie. A clip of his own voice would be sent for
   * transcription and come back as a sentence the child never said, which the
   * matcher would then try to obey.
   */
  setQuiet(quiet: boolean): void {
    if (this.quiet === quiet) return;
    this.quiet = quiet;
    if (quiet) {
      // Thrown away rather than sent: the segment holds the genie's voice.
      //
      // The level watcher also refuses to mark speech while quiet, so either
      // one alone keeps his voice out of a transcript and neither fails a test
      // without the other — remove both and the genie is transcribed. Both are
      // kept on purpose: this one also stops the audio growing while he talks,
      // and that one covers a segment begun before the quiet window opened.
      this.discardSegment();
      // **Reported as not listening, because it is not.** The chip on screen is
      // the child's answer to «when do I talk», and through the genie's own
      // line the honest answer is «not yet» — `look` refuses to mark speech
      // while quiet, so anything said into this window is thrown away. Saying
      // «قل الحرف بصوتك» over the top of him was an invitation to be ignored.
      this.setListening(false);
    } else if (this.wanted) {
      // The line has ended. If `start()` was deferred above there is no stream
      // yet, and this is where the deferral is paid off — without it the ears
      // would stay shut for the whole turn and the child would have to press
      // the chip to be heard at all.
      if (this.stream) this.beginSegment();
      else void this.open();
    }
  }

  stop(): void {
    this.wanted = false;
    this.discardSegment();
    this.setListening(false);
  }

  /** Kept for interface parity: nothing here gives up on a thinking child. */
  stillSpeaking(): void {
    this.silentFor = 0;
  }

  onResult(handler: (result: SpeechResult) => void): Disposable {
    this.resultHandlers.add(handler);
    return { dispose: () => this.resultHandlers.delete(handler) };
  }

  onError(handler: (error: SpeechError) => void): Disposable {
    this.errorHandlers.add(handler);
    return { dispose: () => this.errorHandlers.delete(handler) };
  }

  onStateChange(handler: (listening: boolean) => void): Disposable {
    this.stateHandlers.add(handler);
    return { dispose: () => this.stateHandlers.delete(handler) };
  }

  onRound(handler: (code: string) => void): Disposable {
    this.roundHandlers.add(handler);
    return { dispose: () => this.roundHandlers.delete(handler) };
  }

  dispose(): void {
    this.disposed = true;
    this.wanted = false;
    this.discardSegment();
    if (this.watch !== undefined) clearInterval(this.watch);
    this.watch = undefined;
    this.source?.disconnect();
    this.source = undefined;
    this.analyser = undefined;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = undefined;
    void this.context?.close().catch(() => undefined);
    this.context = undefined;
    this.resultHandlers.clear();
    this.errorHandlers.clear();
    this.stateHandlers.clear();
    this.roundHandlers.clear();
  }

  private async open(): Promise<void> {
    // One at a time. `start()` can be called again while the first permission
    // prompt is still up — a phase change, the frame-loop watchdog — and a
    // second `getUserMedia` would leave a second stream, a second audio
    // context and a second interval running with nothing holding them.
    if (this.opening || this.stream) return;
    this.opening = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          // Left on, unlike the effects meter: the effects need the raw
          // waveform to tell a clap from a breath, and a transcriber needs the
          // cleanest speech the phone can give it.
          autoGainControl: true,
          noiseSuppression: true,
          echoCancellation: true,
        },
      });
      if (this.disposed) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      this.stream = stream;

      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      // **Resumed, or this whole class is deaf.**
      //
      // Chrome starts an `AudioContext` suspended unless it was built inside a
      // user gesture, and this one cannot be: it is built after `getUserMedia`
      // resolves, which is a task of its own. An analyser on a suspended
      // context reads silence for ever — so `look` never marks speech, every
      // segment is thrown away as silence, nothing is ever sent, and the child
      // speaks into a game that writes nothing on the screen and answers
      // nothing. Reported as «لا يتعرف على اجابتي ولا يكتبها».
      //
      // `MicLevel` learned this first and says so in the same words; the two
      // are separate contexts and each has to resume its own.
      await context.resume();
      if (context.state !== 'running') {
        // Said out loud rather than swallowed: deaf for this reason looks
        // exactly like deaf for every other, and this is the one that can be
        // fixed by tapping the screen.
        this.logger.warn('the audio context will not run; nothing will be heard', {
          state: context.state,
        });
      }
      this.context = context;
      this.analyser = analyser;
      this.source = source;
      this.samples = new Float32Array(analyser.fftSize);

      this.watch = setInterval(() => this.look(), WATCH_MS);
      // Not while he is talking: the quiet window can have opened during the
      // permission prompt, and a segment begun inside it records the phone.
      if (this.wanted && !this.quiet) this.beginSegment();
    } catch (error) {
      this.logger.warn('the microphone was refused', { error: String(error) });
      this.emitError(SpeechErrorCode.PermissionDenied, String(error));
    } finally {
      this.opening = false;
    }
  }

  /** Starts a fresh recording segment, discarding anything in flight. */
  private beginSegment(): void {
    if (!this.stream || this.quiet || this.recorder) return;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(this.stream);
    } catch (error) {
      this.logger.warn('this browser cannot record', { error: String(error) });
      this.emitError(SpeechErrorCode.NotSupported, String(error));
      return;
    }
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) parts.push(event.data);
    };
    recorder.onstop = () => {
      const send = this.heardSpeech;
      this.heardSpeech = false;
      this.segmentFor = 0;
      this.silentFor = 0;
      if (send && parts.length > 0) void this.transcribe(new Blob(parts, { type: recorder.mimeType }));
      // Straight into the next segment, so nothing the child says next is
      // missed while the last sentence is still being transcribed.
      this.recorder = undefined;
      if (this.wanted && !this.quiet && !this.disposed) this.beginSegment();
    };
    recorder.start();
    this.recorder = recorder;
    // Here rather than only where a segment ends: one thrown away for the
    // genie's voice would otherwise hand its clock on to the next.
    this.heardSpeech = false;
    this.segmentFor = 0;
    this.silentFor = 0;
    this.quietest = Infinity;
    this.setListening(true);
  }

  /** Ends the segment and sends it, if anything was said in it. */
  private closeSegment(): void {
    if (!this.recorder) return;
    if (this.recorder.state !== 'inactive') this.recorder.stop();
  }

  /** Ends the segment and throws it away. */
  private discardSegment(): void {
    const recorder = this.recorder;
    if (!recorder) return;
    this.heardSpeech = false;
    this.recorder = undefined;
    recorder.onstop = null;
    recorder.ondataavailable = null;
    if (recorder.state !== 'inactive') recorder.stop();
  }

  /**
   * One look at how loud the room is, every tenth of a second.
   *
   * The whole of the voice activity detection, and the reason a sentence is no
   * longer cut in half: Chrome ends an utterance on any pause, and this waits
   * nearly a second — long enough for «ارسم لي…» and then «نجمة» to arrive as
   * one sentence.
   */
  private look(): void {
    const analyser = this.analyser;
    if (!analyser || !this.recorder || this.quiet) return;
    analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const sample of this.samples) sum += sample * sample;
    const rms = Math.sqrt(sum / this.samples.length);

    this.segmentFor += WATCH_MS;
    this.quietest = Math.min(this.quietest, rms);
    // A room that has gone quiet again gets its sensitive ears back.
    if (rms < SPEECH_RMS) this.bar = SPEECH_RMS;

    if (rms >= this.bar) {
      this.heardSpeech = true;
      this.silentFor = 0;
      if (this.segmentFor >= MAX_SEGMENT_MS) {
        this.bar = Math.min(HIGHEST_BAR, Math.max(SPEECH_RMS, this.quietest * ABOVE_THE_ROOM));
        this.closeSegment();
      }
      return;
    }

    this.silentFor += WATCH_MS;
    if (this.heardSpeech && this.silentFor >= SILENCE_MS) {
      this.closeSegment();
      return;
    }
    // Nothing has been said in this segment, so it is only silence being paid
    // for. Rotated and dropped.
    if (!this.heardSpeech && this.segmentFor >= MAX_SILENT_MS) {
      this.discardSegment();
      this.segmentFor = 0;
      if (this.wanted) this.beginSegment();
    }
  }

  private async transcribe(audio: Blob): Promise<void> {
    try {
      const [first, second] = await Promise.all([
        this.read(audio, this.locale),
        // Only ever a help: if it fails, the lesson's own language stands alone.
        this.secondLocale
          ? this.read(audio, this.secondLocale).catch(() => undefined)
          : Promise.resolve(undefined),
      ]);
      if (!first.ok) {
        this.reportRefusal(first.status, first.body);
        return;
      }
      const text = textOf(first.body);
      const other = second?.ok ? textOf(second.body) : '';
      const readings = [...new Set([text, other])].filter(Boolean);
      this.roundHandlers.forEach((handler) => handler(readings.length ? 'heard' : 'no-speech'));
      if (readings.length === 0) {
        // Said nothing we could use. Not an error the child sees — a cough, a
        // door, the dog. The segment is simply gone.
        return;
      }
      const result: SpeechResult = {
        // The second language is the one the child speaks when they are not
        // naming a letter, so it is the one worth showing them. The lesson's
        // own language is still judged first, below.
        transcript: other || text,
        // Scribe returns one reading per language, and the matchers walk a
        // list. Unlike Chrome's five, none of these is a guess at another
        // common word.
        alternatives: readings,
        confidence: Number((first.body as { confidence?: unknown }).confidence ?? 1),
        isFinal: true,
      };
      this.resultHandlers.forEach((handler) => handler(result));
    } catch (error) {
      this.emitError(SpeechErrorCode.Network, String(error));
    }
  }

  /**
   * One clip, read in one language.
   *
   * **The language goes with the clip.** The proxy pins Arabic, because
   * guessing it from one spoken word is a coin toss — but the English alphabet
   * is answered in English («jay», «bee»), and a clip of that sent to an
   * Arabic-pinned service comes back as Arabic letters that spell the sound.
   *
   * The primary subtag only: `ar-SA` carries a region the service does not
   * want, and it accepts a two-letter code as readily as a three-letter one.
   */
  private async read(
    audio: Blob,
    locale: string,
  ): Promise<{ ok: boolean; status: number; body: unknown }> {
    const language = locale.split('-')[0];
    const url = language ? `${this.endpoint}?lang=${encodeURIComponent(language)}` : this.endpoint;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': audio.type || 'audio/webm' },
      body: audio,
    });
    const body: unknown = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, body };
  }

  private reportRefusal(status: number, body: unknown): void {
    const detail = String((body as { error?: unknown }).error ?? status);
    if (status === 503 || status === 401 || status === 402) {
      // No key, a wrong key, or a plan that cannot transcribe. All three mean
      // this path cannot work at all, which the caller handles by keeping the
      // browser's own recogniser rather than by retrying.
      this.logger.warn('the listening proxy cannot transcribe', { status, detail });
      this.emitError(SpeechErrorCode.NotSupported, detail);
      return;
    }
    this.logger.warn('a clip was refused', { status, detail });
    this.emitError(SpeechErrorCode.Network, detail);
  }

  private emitError(code: SpeechErrorCode, message: string): void {
    const error: SpeechError = { code, message };
    this.errorHandlers.forEach((handler) => handler(error));
  }

  private setListening(listening: boolean): void {
    if (this.listening === listening) return;
    this.listening = listening;
    this.stateHandlers.forEach((handler) => handler(listening));
  }
}

function textOf(body: unknown): string {
  return String((body as { text?: unknown }).text ?? '').trim();
}
