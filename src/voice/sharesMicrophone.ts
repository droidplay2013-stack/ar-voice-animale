import { scribeIsReady } from './createRecognizer';

/** Phones hand the microphone to one user at a time; laptops do not. */
export function isPhone(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  return /Android|iPhone|iPad|Mobile/i.test(userAgent);
}

/**
 * Whether the noises and the spoken orders can be heard at the same time.
 *
 * On a phone the browser's own recogniser refuses to share the device, so the
 * dog can only hear a clap while the server is doing the listening. Anywhere
 * else the two are ordinary neighbours.
 */
export function noisesCanShareMicrophone(): boolean {
  return scribeIsReady() || !isPhone();
}
