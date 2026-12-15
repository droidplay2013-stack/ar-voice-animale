import { VOICE_BASE, VOICE_CLIPS } from '@/config/voiceClips';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';

/**
 * The genie's recorded voice.
 *
 * Every line in the offline phrase bank was sung once at build time by a real
 * Arabic voice (`tools/bake-voice.mjs`). This plays those recordings, and says
 * plainly when it cannot, so `SpeechVoice` can fall through for anything a
 * model invented.
 *
 * Looked up by **exact text**, deliberately. No normalisation, no fuzzy match:
 * a near-match would play a recording of a different sentence from the one on
 * screen, which is worse than saying nothing. A miss is cheap and correct.
 *
 * ### One element, unlocked once
 *
 * Browsers refuse `play()` until the page has seen a real user gesture, and a
 * genie that greets the child the moment the studio opens is exactly the case
 * they refuse — the greeting is triggered by a state change, not by the tap
 * that caused it. `NotAllowedError` is what that looks like, and it made the
 * whole recorded voice silent.
 *
 * So playback goes through **a single reused `HTMLAudioElement`** whose `src`
 * changes per line, rather than one element per clip. `unlock()` blesses that
 * one element from inside a real gesture and every later line inherits it.
 * Reusing one element also keeps memory flat where a cache of 123 decoded
 * clips would not, and the audio files stay in the ordinary HTTP cache.
 */

/** How long to wait for a clip before giving up and letting the caller move on. */
const LOAD_TIMEOUT_MS = 1500;

/** Silent, valid, and tiny: a WAV header with no samples, for the unlock tap. */
const SILENCE =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=';

export class VoiceClips implements Disposable {
  private readonly logger: Logger;
  private readonly element: HTMLAudioElement | undefined;
  private unlocked = false;
  private disposed = false;
  /** Bumped per line, so a slow load cannot start over a newer one. */
  private generation = 0;

  constructor(logger: Logger) {
    this.logger = logger.child('VoiceClips');
    // Guarded for the test environment and for any host with no media element.
    this.element = typeof Audio === 'function' ? new Audio() : undefined;
    if (this.element) this.element.preload = 'auto';
  }

  /** Whether this exact line was recorded. */
  has(line: string): boolean {
    return Object.hasOwn(VOICE_CLIPS, line);
  }

  /** How many lines are available, for a log line at boot. */
  get size(): number {
    return Object.keys(VOICE_CLIPS).length;
  }

  /**
   * Blesses the audio element. **Call from inside a user gesture.**
   *
   * Plays a fraction of a second of silence and stops it, which is enough to
   * mark the element as user-initiated. Everything the genie says afterwards
   * plays without asking again. Mirrors `AudioManager.unlock()`, which does the
   * same job for the `AudioContext` — they are separate permissions and both
   * are needed.
   */
  unlock(): void {
    if (this.unlocked || !this.element || this.disposed) return;

    this.unlocked = true;
    this.element.src = SILENCE;

    // Play and stop **in the same breath**. Waiting for the promise and pausing
    // in its `then` leaves a play in flight that the genie's first real line
    // aborts a moment later — the browser reports that as an error, which reads
    // as a failed unlock when in fact the permission was already granted.
    // Starting it is what grants the permission; finishing it is pointless.
    const started = this.element.play() as Promise<void> | undefined;
    this.element.pause();

    // The rejection here is expected and means nothing: either the gesture was
    // missing, in which case the first line finds out anyway, or the pause
    // above aborted a play that had already done its job. jsdom and some
    // embedded browsers return nothing at all from `play()`.
    if (started && typeof started.catch === 'function') void started.catch(() => undefined);
  }

  /**
   * Plays the recording of `line`.
   *
   * Resolves `true` once the clip has started — the caller needs to know
   * whether to try something else, and quickly. It never rejects: a missing
   * file, a codec the browser dislikes, a refused autoplay and a slow network
   * all mean the same thing here.
   */
  async play(line: string, onEnded?: () => void): Promise<boolean> {
    if (this.disposed || !this.element) return false;

    const file = Object.hasOwn(VOICE_CLIPS, line) ? VOICE_CLIPS[line] : undefined;
    if (!file) return false;

    // Stop first, *then* claim a generation. `stop()` bumps the counter itself
    // to orphan whatever was in flight, so claiming before stopping would
    // orphan this call the moment it started — the guard below would always
    // refuse and no line would ever be heard.
    this.stop();
    const mine = ++this.generation;
    const audio = this.element;

    try {
      audio.src = VOICE_BASE + file;
      audio.load();
      await this.ready(audio);
      if (this.disposed || this.generation !== mine) return false;

      audio.onended = () => {
        if (this.generation === mine) onEnded?.();
      };
      const started = audio.play() as Promise<void> | undefined;
      if (started && typeof started.then === 'function') await started;
      this.logger.info(`playing "${line.slice(0, 28)}…" (${audio.duration.toFixed(1)}s)`);
      return true;
    } catch (error) {
      this.logger.info(`could not play the recording of "${line.slice(0, 24)}…"`, error);
      return false;
    }
  }

  stop(): void {
    if (!this.element) return;
    this.generation++;
    this.element.onended = null;
    if (!this.element.paused) this.element.pause();
  }

  /**
   * Warms the HTTP cache for a line.
   *
   * Worth doing for the greeting, which is said the instant the studio opens —
   * the one line with no earlier turn to hide its download behind. A plain
   * `fetch` rather than a media element: this only needs the bytes to be in the
   * cache when the shared element asks for them.
   */
  preload(line: string): void {
    const file = Object.hasOwn(VOICE_CLIPS, line) ? VOICE_CLIPS[line] : undefined;
    if (!file || typeof fetch !== 'function') return;
    void fetch(VOICE_BASE + file, { cache: 'force-cache' }).catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    if (this.element) this.element.src = '';
  }

  /** Resolves when the element can play through, or rejects on a deadline. */
  private ready(audio: HTMLAudioElement): Promise<void> {
    // HAVE_ENOUGH_DATA: a cached clip is already there and needs no waiting.
    if (audio.readyState >= 4) return Promise.resolve();

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        done();
        // Not an error, a deadline. A genie that goes quiet for two seconds
        // waiting on a download has already lost the child's attention.
        reject(new Error('the clip took too long'));
      }, LOAD_TIMEOUT_MS);

      const done = () => {
        clearTimeout(timer);
        audio.oncanplaythrough = null;
        audio.onerror = null;
      };
      audio.oncanplaythrough = () => {
        done();
        resolve();
      };
      audio.onerror = () => {
        done();
        reject(new Error('the clip could not be loaded'));
      };
    });
  }
}
