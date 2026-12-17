/**
 * Whose turn the microphone is, by phase.
 *
 * Android gives the microphone to one user at a time, and this game has two
 * who want it: `getUserMedia` for the noise effects — clap, whistle, breath —
 * and `SpeechRecognition` for everything the child says. They can share one
 * device only because their needs are disjoint in time: the effects matter
 * once there is a shape to play with, and recognition matters while a question
 * stands.
 *
 * **A list of phase names, and the studio's were not on it.** This lived as an
 * expression inside `Game.openMicrophone`, naming `correct`, `word` and
 * `ready` — the quiz's three. `openMicrophone` admits the studio as well, and
 * the genie's phases are `greeting`, `waiting`, `drawing` and `admiring`: not
 * one of them matched, so in that mode the expression released the device on
 * every phase change and never took it back. The effects bar appeared over a
 * freshly drawn shape and could not hear a clap, a whistle or a breath.
 *
 * It is a function in its own file now because the failure was silent in both
 * directions — a phase missing from the list costs the effects, a phase wrongly
 * on it costs every spoken answer — and neither shows up as an error anywhere.
 */

/** The phases in which the noise effects, rather than recognition, hold it. */
const EFFECTS_OWN: ReadonlySet<string> = new Set([
  // The quiz: the letter is won and the child is cheering at it.
  'correct',
  'word',
  'ready',
  // The studio: the genie is drawing, the shape is on the table, and then the
  // two of them are admiring it. `drawing` belongs here even though there is
  // nothing to play with yet — the ears are held through it either way, and
  // handing the device over at the start of the answer rather than partway
  // through it is one fewer tone.
  'drawing',
  'holding',
  'admiring',
]);

export function effectsOwnMicrophone(phase: string): boolean {
  return EFFECTS_OWN.has(phase);
}
