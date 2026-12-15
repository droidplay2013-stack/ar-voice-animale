import type { EventBus } from '@/core/EventBus';
import type { Logger } from '@/core/Logger';
import type { Ticker } from '@/core/Ticker';
import type { GameEvents } from '@/core/events/GameEvents';
import type { GameConfig } from '@/config/gameConfig';
import type { DeviceCapabilities } from '@/platform/Capabilities';

export type GameEventBus = EventBus<GameEvents>;

/**
 * The dependencies every subsystem is allowed to know about. Passed by
 * constructor injection from the composition root (`App`), so no module ever
 * reaches for a global or imports a singleton.
 */
export interface GameContext {
  readonly bus: GameEventBus;
  readonly logger: Logger;
  readonly ticker: Ticker;
  readonly config: GameConfig;
  readonly capabilities: DeviceCapabilities;
}
