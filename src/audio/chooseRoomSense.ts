import type { Logger } from '@/core/Logger';
import { BoardRoomSense } from './BoardRoomSense';
import { ArduinoTransport } from './ArduinoTransport';
import { MicLevel } from './MicLevel';
import type { RoomSense } from './RoomSense';
import { readRoomSenseSource, type RoomSenseSource } from './roomSensePreference';
import { SerialTransport } from './SerialTransport';

/**
 * Builds the ears the adult asked for.
 *
 * Mirrors `createRecognizer` on purpose: one function, read the stored choice,
 * hand back something that satisfies the interface, and never let the choice
 * be a way for the game to fail to start. The phone's microphone is the
 * fallback for everything, because it is the one that needs nothing.
 *
 * **It does not open anything.** Web Serial's port chooser must be called from
 * a tap or it is refused outright, so opening is the caller's business and
 * happens where a tap already is. This only decides which object.
 */
export function chooseRoomSense(
  logger: Logger,
  source: RoomSenseSource = readRoomSenseSource(),
): RoomSense {
  switch (source) {
    case 'board':
      logger.info('the room will be heard through a board over USB');
      return new BoardRoomSense(logger, new SerialTransport(logger));

    case 'simulated':
      logger.info('the room will be heard through the board arithmetic');
      return new BoardRoomSense(logger, new ArduinoTransport(logger));

    default:
      return new MicLevel(logger);
  }
}
