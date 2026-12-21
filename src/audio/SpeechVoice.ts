import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import { clipKeys, pronounce } from './pronounce';
import { VoiceClips } from './VoiceClips';

export interface SpeakOptions {
  readonly onStart?: () => void;
  readonly onEnd?: () => void;
}

/** Rough reading pace for Arabic, used when the platform cannot speak. */
const SECONDS_PER_CHARACTER = 0.075;
const MIN_SILENT_DURATION = 1.2;

/**
 * The guide's voice, in three tiers.
 *
 * 1. **A recording**, for any line in the offline phrase bank. Sung once at
 *    build time by a real Arabic voice, so it sounds like a character rather
 *    than a form being read out.
 * 2. **The browser's speech synthesis**, for lines the model invented, which no
 *    build step could have anticipated.
 * 3. **Silence of the right length**, when the device has no Arabic voice at
 *    all — which is most Android phones. The guide's mouth still moves and the
 *    sequence still times correctly.
 *
 * The child reads the line on screen in every case. **The text is never only
 * audio**, and nothing in the game waits on a sound to continue.
 */
export class SpeechVoice implements Disposable {
  private readonly logger: Logger;
  private readonly clips: VoiceClips;
  private silentTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped per line, so a slow clip cannot start after the next line began. */
  private generation = 0;
  /**
   * The live line's ending, still owed to whoever asked for the line.
   *
   * **A line that is cut short has ended, and the game has to be told.** Every
   * one of the three tiers signals its end through a different channel — the
   * clip through `audio.onended`, synthesis through `utterance.onend`, silence
   * through a timer — and `cancel()` tears all three down. So a cancelled line
   * fired `onStart` and then nothing, for ever.
   *
   * That is survivable almost everywhere, because the next line fires its own
   * pair and whatever the first one switched on gets switched off again. It is
   * not survivable in one place: `VoiceAnswering.setTalking` holds the
   * microphone shut while the guide speaks, and the browser's recogniser has no
   * way back from shut — nothing reopens it but another `setQuiet(false)`, and
   * the one that was coming never arrived. A cancelled last line therefore left
   * the game permanently deaf on the on-device engine while the server-side one
   * recovered by itself, which is exactly the shape of «عند وضع التعرف على
   * الكلام محلياً لا يعمل في بعض الفقرات».
   */
  private ending: (() => void) | undefined;

  /**
   * @param allowSynthesis whether the *device's* voice may read lines that have
   *   no recording. Off by default, because a missing Arabic voice is the norm
   *   on Android and a present one usually sounds like an adult reading a form
   *   — worse for a genie than saying nothing while the line sits on screen.
   *   The recorded voice is unaffected and always plays.
   */
  constructor(
    logger: Logger,
    private readonly locale = 'ar-SA',
    private readonly allowSynthesis = false,
  ) {
    this.logger = logger.child('SpeechVoice');
    this.clips = new VoiceClips(logger);
    this.logger.info(`${this.clips.size} recorded lines available`);
  }

  /** True when this exact line has a recording waiting for it. */
  hasRecording(line: string): boolean {
    return this.clipFor(line) !== undefined;
  }

  /** Fetches a line's recording early. Worth it only for the greeting. */
  preload(line: string): void {
    const key = this.clipFor(line);
    if (key) this.clips.preload(key);
  }

  /**
   * Which key, if any, the bank holds this line under.
   *
   * Clips are keyed by the text handed to the recorder, which is the vowelled
   * form — so that is tried first. The plain form is tried second so that a
   * bank baked before the vowels existed still plays: changing how a line is
   * pronounced must not be able to strike the genie dumb, and a re-bake is a
   * separate step needing a key this code never sees.
   */
  private clipFor(line: string): string | undefined {
    return clipKeys(line).find((key) => this.clips.has(key));
  }

  /**
   * Lets the recorded voice play. **Call from inside a user gesture.**
   *
   * Browsers refuse playback until the page has seen a real tap, and the genie
   * greets the child on a state change rather than on the tap that caused it —
   * precisely the case they refuse. Called alongside `AudioManager.unlock()`,
   * which does the same for the `AudioContext`: two separate permissions.
   */
  unlock(): void {
    this.clips.unlock();
  }

  get isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  /** True when the device can actually pronounce the configured language. */
  get hasVoice(): boolean {
    return this.findVoice() !== undefined;
  }

  speak(text: string, options: SpeakOptions = {}): void {
    // Ends the line that was running, which also pays out its `onEnd` — see
    // `ending`. The old line's end lands a tick before the new line's start, so
    // anything held open across a line boundary closes and reopens rather than
    // staying stuck in either state.
    this.cancel();

    const mine = ++this.generation;
    // **Exactly once, from whichever tier gets there first.** The clip path can
    // reach both `audio.onended` and the fallback; a cancel can race a real
    // ending. Two `onEnd`s for one line would let the microphone reopen in the
    // middle of a sentence, so the second is dropped here rather than guarded
    // at each of the four call sites.
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      if (this.ending === finish) this.ending = undefined;
      options.onEnd?.();
    };
    this.ending = finish;

    const clip = this.clipFor(text);
    if (clip) {
      options.onStart?.();
      void this.clips.play(clip, finish).then((played) => {
        // A clip that arrives after the child has already moved on must not
        // start talking over the next line.
        if (played || this.generation !== mine) return;
        // `onStart` already fired above; the fallback must not fire it twice or
        // the guide's mouth restarts mid-sentence.
        this.speakWithoutClip(text, { onEnd: finish });
      });
      return;
    }

    this.speakWithoutClip(text, { ...options, onEnd: finish });
  }

  /** The two lower tiers: the browser's own voice, or silence of the right length. */
  private speakWithoutClip(text: string, options: SpeakOptions): void {
    if (!this.allowSynthesis || !this.isSupported || !this.hasVoice) {
      this.pretendToSpeak(text, options);
      return;
    }

    try {
      // The device's own voice needs the vowels just as much as the recorder
      // did — more, since it is the one that was guessing wrong out loud.
      const utterance = new SpeechSynthesisUtterance(pronounce(text));
      utterance.lang = this.locale;
      // A slightly slower, higher voice reads as friendly to a child.
      utterance.rate = 0.92;
      utterance.pitch = 1.2;
      const voice = this.findVoice();
      if (voice) utterance.voice = voice;

      utterance.onstart = () => options.onStart?.();
      utterance.onend = () => options.onEnd?.();
      utterance.onerror = () => {
        this.logger.warn('speech failed; falling back to a silent line');
        options.onEnd?.();
      };

      window.speechSynthesis.speak(utterance);
    } catch (error) {
      this.logger.warn('speech synthesis threw', error);
      this.pretendToSpeak(text, options);
    }
  }

  cancel(): void {
    this.generation++;
    this.clips.stop();
    if (this.silentTimer) {
      clearTimeout(this.silentTimer);
      this.silentTimer = undefined;
    }
    if (this.isSupported) window.speechSynthesis.cancel();
    // Last, so that whoever is told the line ended sees a voice that has
    // already stopped — a listener that reopens the microphone here must not
    // find a clip still playing into it.
    const ending = this.ending;
    this.ending = undefined;
    ending?.();
  }

  dispose(): void {
    // Dropped rather than paid out: the line's owner is being torn down in the
    // same breath, and calling back into a half-disposed session is how a
    // teardown turns into a crash.
    this.ending = undefined;
    this.cancel();
    this.clips.dispose();
  }

  private findVoice(): SpeechSynthesisVoice | undefined {
    if (!this.isSupported) return undefined;
    const language = this.locale.split('-')[0] ?? 'ar';
    // Any Arabic voice will do; matching the exact region is a bonus.
    const voices = window.speechSynthesis.getVoices();
    return (
      voices.find((voice) => voice.lang === this.locale) ??
      voices.find((voice) => voice.lang.startsWith(language))
    );
  }

  /** Keeps timing and mouth movement intact on devices with no Arabic voice. */
  private pretendToSpeak(text: string, options: SpeakOptions): void {
    options.onStart?.();
    const seconds = Math.max(MIN_SILENT_DURATION, text.length * SECONDS_PER_CHARACTER);
    this.silentTimer = setTimeout(() => {
      this.silentTimer = undefined;
      options.onEnd?.();
    }, seconds * 1000);
  }
}
