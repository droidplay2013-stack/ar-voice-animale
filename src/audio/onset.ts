/**
 * Says «it has just started» once per held sound.
 *
 * Fires when the strength climbs past `on`, and cannot fire again until it has
 * fallen below `off`. The state is «has fired», not «is above `off`»: the
 * microphone smooths a whistle and a breath into a ramp, and a latch set at the
 * lower threshold on the way *up* is already closed by the time the upper one
 * is reached. Written that way, neither sound ever gave the dog an order.
 */
export class Onset {
  private fired = false;

  constructor(
    private readonly on: number,
    private readonly off: number,
  ) {}

  /** Feed one frame's strength; true on the single frame the sound starts. */
  started(strength: number): boolean {
    if (this.fired) {
      if (strength < this.off) this.fired = false;
      return false;
    }
    this.fired = strength > this.on;
    return this.fired;
  }
}
