import { pressToTalk } from './listeningPolicy';
import type { SpeechRecognizer } from './SpeechRecognizer';

/** Phones hand the microphone to one user at a time; laptops do not. */
export function isPhone(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /Android|iPhone|iPad|Mobile/i.test(userAgent);
}

/**
 * Whether the words and the noises have to take turns with the microphone.
 *
 * Only on a phone, and only while the browser's own recogniser is the one
 * hearing: it refuses to share the device. The server's ears are an ordinary
 * second user of it, and a laptop never minds.
 *
 * Asked of the ears in use rather than of the setting, because a service that
 * runs out in the middle of a lesson hands over to the browser's.
 */
export function mustTakeTurns(ears: Pick<SpeechRecognizer, 'chimes'> | undefined): boolean {
  return isPhone() && pressToTalk(ears);
}
