import type { SpeechRecognizer } from './SpeechRecognizer';

/**
 * Whether the child has to ask before the game opens its ears.
 *
 * **Two ways of hearing, and they want opposite manners.**
 *
 * The server's ears record their own audio and send it. Opening them makes no
 * sound, silence is discarded before it is ever sent, and the ears are only
 * held while a question is standing — so listening continuously costs a few
 * credits per answer and nothing at all in between. There the right manner is
 * no manner: the child talks, and the game hears them. Anything else is a
 * four-year-old being asked to hold a button while they think, which is the
 * one thing they cannot do.
 *
 * The browser's ears are the opposite. Android plays its listening tone on
 * every session they open and the page cannot mute it, so every automatic
 * listening round spends a chime at a child who may not even be looking. Those
 * chimes are what this project spent months rationing — press-to-talk, silent
 * round budgets, quiet windows — and the honest end of that road is to stop
 * opening them at all unless asked. One press, one tone, and the tone means
 * «I am listening now», which is the only thing it could ever usefully mean.
 *
 * Asked for in those words: «نظام من ElevenLabs هذا بلا ضغطة زر، والنظام
 * الثاني عند فشل الأول يكون الكلام فقط بضغطة زر حتى لا تزعجني الطنطنة».
 *
 * Read from the **live** recogniser rather than from how the session started,
 * so a key that dies mid-session moves the whole game from one manner to the
 * other without anything else having to notice.
 *
 * Absent `chimes` means «assume it chimes», which is the safe reading: a mode
 * that guessed wrong the other way would spend tones nobody asked for.
 */
export function pressToTalk(ears: Pick<SpeechRecognizer, 'chimes'> | undefined): boolean {
  return ears?.chimes ?? true;
}
