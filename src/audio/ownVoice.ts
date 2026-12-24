/**
 * How long the phone's own sound may still reach its microphone after the
 * recording has ended, in milliseconds.
 *
 * Three delays add up: the speaker plays late, the microphone delivers late,
 * and a strike is weighed before it is announced. A bark lasts a third of a
 * second, so without this the last one is heard after it is «over» — and the
 * dog that was whistled over puts itself to sleep with its own greeting.
 */
export const SPEAKER_TAIL_MS = 500;

/** Remembers that the phone itself was just making the noise. */
export class OwnVoice {
  private until = 0;

  /** One frame at `now` in ms: may the microphone still be hearing the phone? */
  masks(speaking: boolean, now: number): boolean {
    if (speaking) this.until = now + SPEAKER_TAIL_MS;
    return now < this.until;
  }
}
