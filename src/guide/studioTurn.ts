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
  /**
   * A shape has appeared at least once this session.
   *
   * Kept because the tap is spent on a shape — see `Game`'s `holding` phase —
   * and because a mode whose ears are silent still has to know when a turn
   * began. It no longer decides whether a tap is needed.
   */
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
  if (turn.tapped) return false;
  // **Every turn, on ears that chime — not just the ones after a shape.**
  //
  // The first turn used to open itself even there, on the reasoning that
  // nothing has taught the child the chip is a button yet and a mode that is
  // silent until pressed looks broken. That was a trade against one tone. It is
  // the wrong trade now that the two ways of hearing are two systems: where
  // opening the ears is silent there is no chip to learn, and where it chimes
  // the whole point is that a tone only ever follows a press. Asked for as
  // «النظام الثاني… يكون الكلام فقط بضغطة زر حتى لا تزعجني الطنطنة».
  //
  // What replaces the first free turn is the chip being on screen from the
  // moment the mode knows it can hear, rather than from the first time it
  // opened its ears — see `Game.reportListening`.
  if (turn.chimes) return true;
  return false;
}
