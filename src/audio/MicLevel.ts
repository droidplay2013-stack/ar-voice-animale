import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import type { RoomSense } from './RoomSense';
import { periodicity, VOICED } from './periodicity';
import { brightness, looksLikeWhistle } from './spectrumShape';

/**
 * How loud the room is, and when something in it went bang.
 *
 * Two numbers for two effects the child drives with their own body: shouting
 * swells the letter, clapping makes it jump. The buttons that stood in for
 * these are still there and still work — this is the thing they were standing
 * in for.
 *
 * **Not `MusicAnalyser`.** That reads an `HTMLAudioElement` and is tuned for
 * music: three frequency bands, a spectrum, a beat detector that expects a
 * drum every half second. A child in a bedroom is a different problem —
 * loudness over a noise floor, and one sharp transient — and the settings a
 * microphone needs are the opposite of the ones a line input needs.
 *
 * ### The three switches that had to be off
 *
 * A browser hands you a microphone configured for a phone call, and every one
 * of those defaults destroys what is being measured here:
 *
 *  - **Auto gain control** exists to make a quiet talker and a loud talker
 *    sound the same. That is precisely the difference this reads.
 *  - **Noise suppression** is trained to remove short non-speech sounds. A
 *    clap is a short non-speech sound.
 *  - **Echo cancellation** subtracts what the speaker is playing, and the
 *    genie's voice comes out of that speaker — but it also gates the input in
 *    ways that swallow a sudden shout.
 */

export interface RoomSound {
  /** 0 to 1, where 1 is as loud as this child has been so far. */
  readonly level: number;
  /** True for the one frame a clap lands on. */
  readonly clap: boolean;
  /** True for the one frame a finger snap lands on. */
  readonly snap: boolean;
  /** 0 to 1: how hard the child is blowing at the phone right now. */
  readonly blow: number;
  /** 0 to 1: how steadily the child is whistling right now. */
  readonly whistle: number;
}

/**
 * Below this share of the running peak, it is the room rather than the child.
 *
 * Was 0.18, which is a wide dead band: ordinary loud speech sat inside it and
 * the letter did not begin to move until the child was already shouting, so
 * the effect felt like a switch rather than a dial. Narrow enough now that
 * raising the voice starts it growing straight away, and still above the
 * breathing and the room.
 */
const FLOOR_SHARE = 0.1;
/**
 * How fast the loudness rises and falls, per second. Fast up, slow down.
 *
 * The fall was quick enough to read as the letter being switched off the
 * instant the child drew breath. Slower, it sinks back — which is what a thing
 * settling looks like, and it also rides over the gaps in a long «آآآ».
 */
const ATTACK = 20;
const DECAY = 2.6;
/**
 * How quickly the running peak forgets the loudest moment so far.
 *
 * Faster than it was. The peak is what makes one shout reach 1 on any
 * microphone, but held too long it also means that after a single very loud
 * noise — a clap, a door — everything the child does for the next half minute
 * reads as quiet and nothing moves.
 */
const PEAK_FORGET = 0.35;
/**
 * The quietest the running peak may ever be.
 *
 * Without a floor the peak starts near silence, and the first thing it meets —
 * breathing, a chair, the room — becomes "as loud as this child gets". The
 * letter then sits visibly swollen before anybody has said a word, and the
 * shout has nowhere left to go. This is roughly a child speaking normally at
 * arm's length, so ordinary room noise reads as nothing and only a raised
 * voice moves it.
 */
const MIN_PEAK_OVER_ROOM = 8;
/** A clap must be this many times the recent average to count. */
const CLAP_RATIO = 2.6;
/**
 * How far a strike's **loudest sample** must tower over the room.
 *
 * **The rule the snap was missing.** Everything else here is judged on the RMS
 * over the analyser's window — twenty-one milliseconds at 48 kHz — and a strike
 * is the one sound that does not fill its window. A clap's thump and ring take
 * up about half of it, so its RMS is two fifths of its peak. A fingertip crack
 * lasts three milliseconds, so its RMS is a fifth. Work that through and a snap
 * has to peak *twice as loud as a clap* to clear the same RMS gate — so an
 * ordinary snap at arm's length was dropped in silence while claps went
 * through, which is «افرقع فلا يستجيب» down to the letter.
 *
 * Judged on the peak instead, the two are the same sound at the same distance.
 * The board path reached this conclusion first and for the same reason, which
 * is why a snap works there and did not here.
 *
 * Ten times the room, where the room is an RMS: steady noise peaks at under
 * twice its own RMS, so this is about five times anything the room does by
 * itself.
 */
const HIT_PEAK_OVER_ROOM = 10;
/** …and this many times the recent peaks, so a steady clatter is not a strike. */
const HIT_PEAK_RATIO = 3;
/** …and this loud in absolute terms, so a cough in silence is not a clap. */
const CLAP_OVER_ROOM = 5;
/**
 * How long to wait for the other user of the microphone to let go.
 *
 * Speech recognition and these effects take turns, and `abort()` on the
 * recogniser returns well before the operating system has released the device.
 * Asking inside that window succeeds and yields a dead stream.
 */
const HANDOVER_MS = 250;

/** Quieter than this and a stray tone in the room is not a child whistling. */
const WHISTLE_OVER_ROOM = 2.5;

/** The shortest gap between two claps, in seconds. */
const CLAP_GAP = 0.22;

/**
 * How long a strike is watched before it is believed, in seconds.
 *
 * Seventy milliseconds, which is what the board path settled on and for the
 * same reason: long enough that a syllable is still going, short enough that
 * nobody notices the wait. In seconds and not in frames, because the frame rate
 * here is whatever the renderer is managing at the time.
 */
const TAIL_SECONDS = 0.07;

/** Above this share of the strike's own peak, the sound has not finished. */
const RING_SHARE = 0.65;

/** At most this share of the watched frames may still be ringing. */
const RING_ALLOWED_SHARE = 1 / 3;
/**
 * Above this share of the energy up high, the transient was a snap.
 *
 * Left at a half. It was briefly lowered on the reasoning that a handset
 * microphone rolls off above eight kilohertz and so measures a snap as less
 * bright than it is — but working that through, the rolloff removes energy
 * from the *top* of the band being measured and almost none from below two
 * kilohertz, so the share barely moves. No test could tell the two values
 * apart either. The snap was failing for the reason the clap was: an absolute
 * loudness floor that a quiet microphone never reached.
 *
 * Two palms move air, so a clap is a thump with a crack on top of it and
 * carries real low and mid energy. A snap is skin slapping a palm after the
 * nail lets go — almost no air moves, and what arrives is nearly all crack.
 * One transient is therefore always exactly one of the two.
 */
const SNAP_BRIGHTNESS = 0.5;
/**
 * How long unvoiced noise has to last before it is breath rather than a bang.
 *
 * A clap is over in a twentieth of a second; nobody blows for less than a
 * quarter. This is the only thing distinguishing them, since both are
 * turbulence with no pitch in them.
 */
const BLOW_HOLD = 0.18;

/**
 * Quieter than this and it is the room breathing, not a child.
 *
 * Low, because a blow across a microphone that has already high-passed it is
 * much quieter at the page than it sounds in the room, and the pitch test is
 * what is actually keeping speech out — this only has to keep out silence.
 */
const BLOW_OVER_ROOM = 2;
/** How fast the blow reading rises and falls, per second. */
const BLOW_ATTACK = 12;
const BLOW_DECAY = 7;

/**
 * How fast the room's noise floor is allowed to rise, as a multiplier per
 * second.
 *
 * A **decaying minimum**, which is the standard way to estimate a noise floor
 * and the only one that works from a cold start: it drops to any quieter
 * moment instantly and creeps up otherwise. Chasing it with an envelope was
 * tried first and is wrong at the beginning — the estimate starts far below
 * the truth and climbs so slowly that, for the first half-minute, ordinary
 * room tone measures as a shout.
 *
 * At this rate a child shouting for two seconds lifts the floor less than
 * threefold, and the next quiet frame puts it straight back.
 */
const ROOM_RISE_PER_SECOND = 0.5;
/** The quietest the room is ever taken to be, so silence cannot divide by zero. */
const ROOM_MINIMUM = 0.0015;

export class MicLevel implements RoomSense, Disposable {
  private readonly logger: Logger;
  private context: AudioContext | undefined;
  private stream: MediaStream | undefined;
  private analyser: AnalyserNode | undefined;
  /** Held only so the graph can be taken apart again — see `release`. */
  private source: MediaStreamAudioSourceNode | undefined;
  private samples = new Float32Array(0);
  private spectrum = new Float32Array(0);
  /** The same bins as power rather than decibels. Reused: this runs per frame. */
  private power = new Float32Array(0);
  /** Hertz per frequency bin, so the low band can be found at any sample rate. */
  private binHz = 0;
  /** Scratch for `periodicity`, sized with the window. */
  private period = new Float32Array(0);
  /** The strike being watched: its loudness, its brightness, and the wait. */
  private strike = 0;
  private strikeBright = 0;
  private weighing = 0;
  private ringing = 0;
  private watched = 0;
  private blowing = 0;
  /** Seconds of unbroken unvoiced noise, which is what makes it a blow. */
  private windHeld = 0;
  /** How steady the whistle is, 0 to 1. */
  private whistling = 0;

  private smoothed = 0;
  private peak = ROOM_MINIMUM * MIN_PEAK_OVER_ROOM;

  /**
   * What the room sounds like with nobody doing anything.
   *
   * Starts high so the very first frame snaps it down to the truth rather
   * than spending half a minute climbing to it.
   */
  private room = 1;
  private average = 0;
  /** The recent loudest samples, mirroring `average`. See `HIT_PEAK_RATIO`. */
  private peakAverage = 0;
  private sinceClap = CLAP_GAP;
  private lastTime: number | undefined;
  /** The acquisition in flight, so a second request joins it rather than failing. */
  private opening: Promise<boolean> | undefined;
  private refusal: 'insecure' | 'unsupported' | 'denied' | undefined;
  private disposed = false;

  /** Reused every frame: this is read sixty times a second. */
  private readonly sound = { level: 0, clap: false, snap: false, blow: 0, whistle: 0 };

  constructor(logger: Logger) {
    this.logger = logger.child('MicLevel');
  }

  get isOpen(): boolean {
    return this.analyser !== undefined;
  }

  /**
   * Why it is not listening, when it is not.
   *
   * `undefined` once it has opened. The three cases need three different
   * things from the person holding the phone — a different URL, a different
   * browser, or a tap on "allow" — and they are indistinguishable from the
   * outside without this.
   */
  get refusedBecause(): 'insecure' | 'unsupported' | 'denied' | undefined {
    return this.analyser ? undefined : this.refusal;
  }

  /**
   * Opens the microphone. Safe to call repeatedly.
   *
   * Resolves false on a refusal, which is ordinary: the buttons carry both
   * effects, so a child whose parent said no to the microphone loses nothing
   * but the nicer way of doing it.
   */
  async start(): Promise<boolean> {
    if (this.disposed || this.analyser) return this.analyser !== undefined;
    // A request that lands while another is still in flight waits for it,
    // rather than being dropped. Opening a microphone takes a few hundred
    // milliseconds on a phone, and a dropped request is a microphone that
    // stays shut for the rest of the round with nothing anywhere reporting it.
    if (this.opening) return this.opening;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      // `navigator.mediaDevices` is **undefined** on an insecure origin, not
      // merely refused — so this is almost always a page opened over plain
      // http rather than a device without a microphone. Saying which is the
      // difference between a fixable problem and a mysterious one.
      this.refusal =
        typeof window !== 'undefined' && !window.isSecureContext ? 'insecure' : 'unsupported';
      return false;
    }

    this.opening = this.open();
    try {
      return await this.opening;
    } finally {
      this.opening = undefined;
    }
  }

  private async open(): Promise<boolean> {
    try {
      // A breath before asking. Speech recognition has just been told to let
      // go, and `abort()` returns long before Android has actually freed the
      // device — so a request sent in the same tick gets a stream that reads
      // silence for its whole life, with no error to show for it.
      await new Promise((settle) => setTimeout(settle, HANDOVER_MS));
      if (this.disposed) return false;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          autoGainControl: false,
          noiseSuppression: false,
          echoCancellation: false,
        },
      });
      if (this.disposed) {
        for (const track of stream.getTracks()) track.stop();
        return false;
      }

      // One context for the whole session, created here — inside the gesture
      // that opened the mode. A context built later, when no tap is in flight,
      // starts suspended and cannot always be resumed, and an analyser on a
      // suspended context reads silence for ever. Releasing the microphone
      // between uses must therefore not take the context with it.
      const context = this.context ?? new AudioContext();
      const analyser = context.createAnalyser();
      // Small on purpose. This measures loudness, not pitch, and a short window
      // is what lets a clap register in the frame it happened rather than three
      // frames later.
      // 1024 rather than 512: the blow test needs enough frequency bins below
      // 320 Hz to mean anything, and at 512 there are barely three of them.
      // The cost is a 23 ms window, which the clap can afford.
      analyser.fftSize = 1024;
      // No smoothing. The default averages each bin with the last frame's, by
      // four parts to one — which smears a clap across the next quarter second
      // of spectra and makes every judgement about *this* frame a judgement
      // about the one before it.
      analyser.smoothingTimeConstant = 0;
      // **Kept, because it has to be disconnected again.** This was written
      // inline — `createMediaStreamSource(stream).connect(analyser)` — with
      // nothing holding the node, so `release()` stopped the stream's tracks
      // and left a live capture node wired into a *running* audio context. Two
      // consequences, and the second is the one that was reported from the
      // phone for weeks: every handover added another source and another
      // analyser to a graph nothing ever tore down, and the input route stayed
      // open, so the recogniser that was supposed to be taking the microphone
      // over never actually got it.
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      await context.resume();

      this.source = source;
      this.stream = stream;
      this.context = context;
      this.analyser = analyser;
      this.samples = new Float32Array(analyser.fftSize);
      this.spectrum = new Float32Array(analyser.frequencyBinCount);
      this.power = new Float32Array(analyser.frequencyBinCount);
      // A quarter of the window: `periodicity` decimates by four.
      this.period = new Float32Array(analyser.fftSize / 4);
      this.binHz = context.sampleRate / analyser.fftSize;
      this.lastTime = undefined;
      return true;
    } catch (error) {
      this.refusal = 'denied';
      this.logger.info('no microphone for the effects', error);
      return false;
    }
  }

  /**
   * Hands the microphone back, keeping the context and the permission.
   *
   * **Speech recognition cannot share a microphone.** The browser's recogniser
   * opens its own capture, and on Android it simply returns nothing while
   * another one is held — so while the quiz is waiting for a spoken answer,
   * this has to let go. It is handed straight back the moment the question is
   * over, and `start()` then costs nothing but a new stream: permission is
   * already granted, and the audio context is still running.
   */
  release(): void {
    // The graph first, then the device. Stopping the tracks of a stream whose
    // source node is still connected leaves the capture route open on Android,
    // and the whole point of this method is to hand the device back.
    this.source?.disconnect();
    this.source = undefined;
    this.analyser?.disconnect();
    this.analyser = undefined;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = undefined;
    this.smoothed = 0;
    this.blowing = 0;
    this.windHeld = 0;
    this.whistling = 0;
    this.weighing = 0;
    this.ringing = 0;
    this.watched = 0;
    this.strike = 0;
    this.strikeBright = 0;
    this.lastTime = undefined;
    this.sound.level = 0;
    this.sound.clap = false;
    this.sound.snap = false;
    this.sound.blow = 0;
    this.sound.whistle = 0;
  }

  /** Closes it for good, context and all. */
  stop(): void {
    this.release();
    void this.context?.close().catch(() => {
      // A context that is already closing throws; nothing here can act on it.
    });
    this.context = undefined;
    this.smoothed = 0;
    this.blowing = 0;
    this.windHeld = 0;
    this.whistling = 0;
    this.weighing = 0;
    this.ringing = 0;
    this.watched = 0;
    this.strike = 0;
    this.strikeBright = 0;
    this.sound.level = 0;
    this.sound.clap = false;
    this.sound.snap = false;
    this.sound.blow = 0;
    this.sound.whistle = 0;
  }

  /**
   * This frame's loudness and whether a clap landed.
   *
   * Returns silence when the microphone is shut, so a caller never has to ask
   * whether it is open before using the answer.
   */
  /**
   * The capture's sample rate, for a consumer that has to resample.
   *
   * Undefined until the microphone is open, because there is no such thing as
   * the rate of a context that does not exist yet.
   */
  get sampleRate(): number | undefined {
    return this.context?.sampleRate;
  }

  /**
   * The most recent `count` raw samples, for a consumer doing its own judging.
   *
   * **Why this exists at all.** The simulated board needs a microphone and
   * nothing else from this class: it does its own arithmetic, the Arduino's,
   * and never calls `read()`. Opening a second capture of its own would mean
   * copying the part of this file that was hardest to get right — the breath
   * before asking, the retained source node, the reused context, the three
   * kinds of refusal — and the comments on those record bugs that took weeks to
   * find from a phone. So the microphone is shared and the judgement is not.
   *
   * The window is capped by `fftSize`, which is 1024: enough for 20 ms at both
   * 44.1 kHz (882 samples) and 48 kHz (960).
   */
  rawWindow(count: number): Float32Array | undefined {
    const analyser = this.analyser;
    if (!analyser || count <= 0) return undefined;
    analyser.getFloatTimeDomainData(this.samples);
    const want = Math.min(count, this.samples.length);
    // The newest samples sit at the end of the buffer.
    return this.samples.subarray(this.samples.length - want);
  }

  read(): RoomSound {
    const analyser = this.analyser;
    if (!analyser) {
      this.sound.level = 0;
      this.sound.clap = false;
      this.sound.blow = 0;
      return this.sound;
    }

    const now = performance.now() * 0.001;
    // Clamped, like every other delta in the game: a backgrounded tab hands
    // back several seconds and would snap everything to full.
    const delta = Math.max(0.0001, Math.min(0.1, this.lastTime ? now - this.lastTime : 0.016));
    this.lastTime = now;

    analyser.getFloatTimeDomainData(this.samples);
    let sum = 0;
    // The loudest single sample, taken in the walk the loudness already makes.
    // Free, and it is the only thing in the window that a three-millisecond
    // crack puts its whole self into. See `HIT_PEAK_OVER_ROOM`.
    let peakSample = 0;
    for (let i = 0; i < this.samples.length; i++) {
      const value = this.samples[i] as number;
      sum += value * value;
      const size = value < 0 ? -value : value;
      if (size > peakSample) peakSample = size;
    }
    const rms = Math.sqrt(sum / this.samples.length);

    // **Everything below is measured in multiples of the room, not in absolute
    // numbers.** Automatic gain control is switched off here on purpose — it
    // exists to flatten exactly the differences these effects read — and the
    // price is that the raw signal from a handset microphone is very quiet and
    // its scale is unknowable from here. Every fixed threshold was therefore a
    // guess in a unit that varies by an order of magnitude between devices,
    // which is why a snap did nothing on one phone and a shout barely moved
    // the letter. Learned from the room, they mean the same thing everywhere.
    this.room = Math.max(
      ROOM_MINIMUM,
      Math.min(rms, this.room * Math.exp(ROOM_RISE_PER_SECOND * delta)),
    );
    const clapFloor = this.room * CLAP_OVER_ROOM;
    const blowFloor = this.room * BLOW_OVER_ROOM;
    const whistleFloor = this.room * WHISTLE_OVER_ROOM;

    // **The one measurement that separates all three effects.** A shout is
    // *voiced* — vocal folds, a pitch, a comb of harmonics. A clap and a blow
    // are not: both are turbulence, and they differ from each other only in
    // how long they last.
    //
    // Routing on this is what stops a clap growing the letter. Before it, a
    // clap was simply a loud moment, and loudness was all the swell knew — so
    // every clap gave a jump *and* a lurch in size.
    const spectrum = this.readSpectrum(analyser);
    // **Read in the time domain, because the spectrum could not answer it.**
    // See `periodicity`: counting prominent bins called half of all real
    // breath a voice, which is what broke the blow, the snap and the letter at
    // once. `this.samples` is already filled, above, for the loudness.
    // The context's rate, not the analyser's — a stand-in analyser in a test
    // has no context of its own, and the rate is the context's property anyway.
    const rate = this.context?.sampleRate ?? 0;
    const voiced = periodicity(this.samples, rate, this.period) >= VOICED;
    // Asked before anything else uses `voiced`, because a whistle *is* tonal
    // and would otherwise swell the letter as though it were a shout. It is a
    // single tone where a voice is a comb, and it gets its own answer.
    const whistling =
      rms >= whistleFloor && looksLikeWhistle(spectrum, this.binHz, this.power) ? 1 : 0;

    // The running peak is what makes this work on any microphone in any room:
    // a quiet phone held at arm's length and a loud one held close both reach
    // 1 when the child is shouting as loudly as they are going to.
    this.peak = Math.max(
      rms,
      this.room * MIN_PEAK_OVER_ROOM,
      this.peak - this.peak * PEAK_FORGET * delta,
    );
    const floor = this.peak * FLOOR_SHARE;
    const measured =
      this.peak > floor ? Math.min(1, Math.max(0, (rms - floor) / (this.peak - floor))) : 0;
    // Only a voice swells the letter. A clap is loud and is not a voice, so it
    // no longer counts; neither does a blow, which has its own answer.
    // And a whistle needs excluding **by name**. It did not when the voicing
    // test counted prominent bins, because a comb was what that looked for.
    // A period is not: a pure tone repeats at every multiple of its own period,
    // so a whistle scores as high as any voice. Nothing in the period can tell
    // the two apart, so the exclusion is written here rather than hidden in it.
    const loudness = voiced && !whistling ? measured : 0;

    // Asymmetric, and the asymmetry is the whole feel of it: the letter must
    // leap the instant the child shouts and sink back slowly enough to look
    // like it is settling rather than being switched off.
    const chase = 1 - Math.exp(-(loudness > this.smoothed ? ATTACK : DECAY) * delta);
    this.smoothed += (loudness - this.smoothed) * chase;

    // A clap is a transient: far louder than the moment before it. Compared
    // against a slow average rather than a fixed number, so it works in a quiet
    // room and in a noisy one.
    this.sinceClap += delta;
    let clapped = false;
    let snapped = false;
    if (this.weighing > 0) {
      // **Watching the strike finish — the test that replaced `!voiced`.**
      // A transient used to have to read as unvoiced, and the measure that
      // answered that called half of all real breath a voice, so the snap did
      // nothing most of the time. What actually separates a strike from a
      // shouted syllable is not its shape but that **it is over**: seventy
      // milliseconds after a clap the room is back where it was, and seventy
      // milliseconds into a syllable the child is still saying it. The board
      // path measured the same thing and found no overlap — a clap sits at 5%
      // of its own peak, a snap at 17%, a syllable at 78% and above.
      this.weighing -= delta;
      this.watched += 1;
      if (rms > this.strike) this.strike = rms;
      else if (rms >= this.strike * RING_SHARE) this.ringing += 1;
      if (this.weighing <= 0) {
        this.weighing = 0;
        if (this.watched > 0 && this.ringing / this.watched <= RING_ALLOWED_SHARE) {
          // Which of the two it was comes from the only thing that separates
          // them — how much of it is up high — measured at the strike and not
          // now, because by now the crack is gone and only the room is left.
          snapped = this.strikeBright >= SNAP_BRIGHTNESS;
          clapped = !snapped;
          this.sinceClap = 0;
        }
      }
    } else if (
      this.sinceClap >= CLAP_GAP &&
      // Either the window as a whole jumped — a clap, which fills it — or its
      // loudest sample did, which is the only trace a crack leaves. Both lead
      // into the same seventy-millisecond watch, and that watch is what rejects
      // a shouted syllable; this only decides what is worth watching.
      ((rms > clapFloor && rms > this.average * CLAP_RATIO) ||
        (peakSample > this.room * HIT_PEAK_OVER_ROOM &&
          peakSample > this.peakAverage * HIT_PEAK_RATIO))
    ) {
      this.strike = rms;
      this.strikeBright = brightness(this.spectrum, this.binHz, this.power);
      this.ringing = 0;
      this.watched = 0;
      this.weighing = TAIL_SECONDS;
    }
    // The room a strike is judged against is the room from *before* it, not the
    // strike's own tail, so the average stops while one is being weighed.
    if (this.weighing <= 0) {
      const chaseRoom = 1 - Math.exp(-3 * delta);
      this.average += (rms - this.average) * chaseRoom;
      this.peakAverage += (peakSample - this.peakAverage) * chaseRoom;
    }

    // Breath and a clap are both unvoiced noise; only their length tells them
    // apart. Requiring the noise to have *lasted* is what keeps a clap from
    // blowing the dust apart on its way past.
    // A whistle is unvoiced and sustained, which is the definition of breath
    // here — so without excluding it, whistling scattered the dust instead of
    // lifting the letter, and did both at once.
    this.windHeld = !voiced && !whistling && rms >= blowFloor ? this.windHeld + delta : 0;
    const wind = this.windHeld >= BLOW_HOLD ? 1 : 0;
    const blowChase = 1 - Math.exp(-(wind > this.blowing ? BLOW_ATTACK : BLOW_DECAY) * delta);
    this.blowing += (wind - this.blowing) * blowChase;

    this.sound.level = this.smoothed;
    this.sound.clap = clapped;
    this.sound.snap = snapped;
    const whistleChase = 1 - Math.exp(-(whistling > this.whistling ? 16 : 6) * delta);
    this.whistling += (whistling - this.whistling) * whistleChase;

    this.sound.blow = this.blowing;
    this.sound.whistle = this.whistling;
    return this.sound;
  }

  /** This frame's spectrum in decibels, unsmoothed. */
  private readSpectrum(analyser: AnalyserNode): Float32Array {
    analyser.getFloatFrequencyData(this.spectrum);
    return this.spectrum;
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
  }
}
