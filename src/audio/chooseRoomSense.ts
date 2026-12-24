import type { Logger } from '@/core/Logger';
import { BoardRoomSense } from './BoardRoomSense';
import { ArduinoTransport } from './ArduinoTransport';
import { MicLevel } from './MicLevel';
import type { RoomSense } from './RoomSense';
import { readRoomSenseSource, type RoomSenseSource } from './roomSensePreference';
import { SerialTransport } from './SerialTransport';

/**
 * The ears the game plays on: the phone's microphone, always.
 *
 * **This used to read the switch, and that was the bug.** A board — simulated
 * or real — was allowed to decide the four effects for the running game, and
 * two faults followed immediately: on a laptop the letter inflated with nobody
 * speaking, because the ported arithmetic reports a level in a scale the game
 * reads differently; and on a phone the effects stopped separating cleanly,
 * because a 10 kHz decimated window is a worse instrument for that than the
 * FFT the game was built on.
 *
 * Neither is mysterious, and neither is worth chasing. The FFT is the measured
 * instrument here: it has separated clap, tongue click, whistle and blow across every
 * session of tuning this game has had. The board's arithmetic is a faithful
 * port of the sketch and a true demonstration — and a demonstration is what it
 * now is, on the start page, where it can be shown and watched without the
 * game depending on it. «فقط اعتمد على المايك في العمل الرسمي».
 *
 * So there is nothing left here to decide, and that is deliberate: a function
 * that cannot pick the wrong source cannot regress this way again.
 */
export function chooseRoomSense(logger: Logger): RoomSense {
  return new MicLevel(logger);
}

/**
 * The ears the **demonstration** runs on, which is a different question.
 *
 * Only the start page calls this: the bench and the circuit drawing, where the
 * point is to show a board working. A real board if one has been paired over
 * USB, the sketch's own arithmetic otherwise, and the phone's microphone only
 * when neither is being demonstrated.
 *
 * **It does not open anything.** Web Serial's port chooser must be called from
 * a tap or it is refused outright, so opening is the caller's business and
 * happens where a tap already is. This only decides which object.
 */
export function chooseDemoSense(
  logger: Logger,
  source: RoomSenseSource = readRoomSenseSource(),
): RoomSense {
  switch (source) {
    case 'board':
      logger.info('the demonstration will run on a board over USB');
      return new BoardRoomSense(logger, new SerialTransport(logger));

    case 'simulated':
      logger.info('the demonstration will run on the board arithmetic');
      return new BoardRoomSense(logger, new ArduinoTransport(logger));

    default:
      return new MicLevel(logger);
  }
}
