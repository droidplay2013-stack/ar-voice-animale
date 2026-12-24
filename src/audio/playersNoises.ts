import type { RoomSound } from './MicLevel';
import { OwnVoice } from './ownVoice';

/**
 * How long a microphone that has just opened is not believed, in milliseconds.
 *
 * It opens exactly as the letter is won, so its first moments hold the switch
 * itself and the tail of the child's own answer.
 */
export const SETTLE_MS = 700;

const NOTHING: RoomSound = Object.freeze({
  level: 0,
  clap: false,
  tongue: false,
  blow: 0,
  whistle: 0,
});

/**
 * Lets through only the noises the player made.
 *
 * **The letter was acting on the genie's praise.** The microphone runs without
 * echo cancellation, because that is what eats a clap, so «أحسنت!» out of the
 * phone's own speaker came back in as a shout, a clap and a breath at once, on
 * the very frame the letter appeared. While he speaks, and for a moment after,
 * and for a moment after the microphone opens, there is nothing to answer.
 */
export class PlayersNoises {
  private readonly ownVoice = new OwnVoice();
  private openedAt: number | undefined;

  /** One frame. Call it with the microphone shut too, or it cannot see it open. */
  hear(sound: RoomSound | undefined, genieTalking: boolean, now: number): RoomSound {
    const speaking = this.ownVoice.masks(genieTalking, now);
    if (!sound) {
      this.openedAt = undefined;
      return NOTHING;
    }
    this.openedAt ??= now;
    return speaking || now - this.openedAt < SETTLE_MS ? NOTHING : sound;
  }
}

/** Below this a held sound is over; the smoothing never quite reaches zero. */
const OVER = 0.02;

/**
 * Says how strong a held sound is only while there is one, and once that it ended.
 *
 * The microphone used to report «no shout» sixty times a second, over the top of
 * the button the child was holding down for exactly that shout.
 */
export class HeldSound {
  private sounding = false;

  constructor(private readonly send: (strength: number) => void) {}

  now(strength: number): void {
    const on = strength > OVER;
    if (on || this.sounding) this.send(on ? strength : 0);
    this.sounding = on;
  }
}
