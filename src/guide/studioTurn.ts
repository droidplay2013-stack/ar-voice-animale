/**
 * Whether the studio's next turn is waiting on a tap.
 *
 * **The tap buys silence, and silence can be free.** The hold exists for one
 * reason: opening Android's own recogniser plays a tone the page cannot mute,
 * and a tone arriving while the child is still playing with the shape they just
 * won reads as an interruption rather than an invitation. Asked for in those
 * words: «ما بدي طنطة وكأنه يستعد للسماع… يجب أن أضغط».
 *
 * When the ears make no sound there is nothing left to buy, and the hold turns
 * into a cost of its own — a child told to press a button to avoid a tone that
 * was never going to play. So it lifts, and the studio simply keeps listening:
 * «طالما لا يوجد طنطنة». The chip stays on screen as a way back if the ears
 * ever fall back to the browser's.
 *
 * A function rather than a method because the rule is read from four places —
 * the phase change, the end of the genie's line, the frame-loop watchdog, and
 * the test harness — and the three in `Game` live in a class that needs WebGL
 * to build. It was restated in each of them once, and the copies drifted.
 */
export interface StudioTurn {
  /** A shape has appeared at least once this session. */
  readonly drewSomething: boolean;
  /** The chip, or «التالي», has been pressed since that shape appeared. */
  readonly tapped: boolean;
  /**
   * Whether opening the ears makes a sound the child can hear.
   *
   * Read from the **live** recogniser rather than from how the session started,
   * so a mid-session fall back to the browser's ears puts the hold back.
   */
  readonly chimes: boolean;
}

export function studioNeedsTap(turn: StudioTurn): boolean {
  if (!turn.drewSomething || turn.tapped) return false;
  return turn.chimes;
}
