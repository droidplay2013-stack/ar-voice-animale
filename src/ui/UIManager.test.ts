import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UIManager } from './UIManager';
import { EventBus } from '@/core/EventBus';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { Ticker } from '@/core/Ticker';
import { GameStateId } from '@/app/GameState';
import { MENU_ENTRIES } from './screens/MenuScreen';
import { gameConfig } from '@/config/gameConfig';
import type { GameContext, GameEventBus } from '@/app/GameContext';
import type { GameEvents } from '@/core/events/GameEvents';
import type { DeviceCapabilities } from '@/platform/Capabilities';

const capableDevice: DeviceCapabilities = {
  webgl: true,
  webxr: true,
  immersiveAR: true,
  speechRecognition: true,
  webAudio: true,
  secureContext: true,
  touch: true,
};

function createContext(capabilities: DeviceCapabilities = capableDevice): {
  context: GameContext;
  bus: GameEventBus;
} {
  const bus = new EventBus<GameEvents>();
  return {
    bus,
    context: {
      bus,
      logger: Logger.create(LogLevel.Silent, new MemorySink()),
      ticker: new Ticker(),
      config: gameConfig,
      capabilities,
    },
  };
}

describe('UIManager', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = document.createElement('div');
    document.body.replaceChildren(root);
  });

  it('renders the boot screen on start', () => {
    const { context } = createContext();
    const ui = new UIManager(root, context);

    ui.start();

    expect(root.querySelector('.message')).not.toBeNull();
  });

  it('swaps to the menu when the state changes', () => {
    const { context, bus } = createContext();
    const ui = new UIManager(root, context);
    ui.start();

    bus.emit('state:changed', { from: GameStateId.Boot, to: GameStateId.Menu });

    // Counted against the table rather than a literal: the menu grows with the
    // game, and a hard number here fails every time a mode is added while
    // testing nothing about whether the menu actually rendered.
    expect(root.querySelectorAll('.menu__button')).toHaveLength(MENU_ENTRIES.length);
    expect(root.querySelector('.message')).toBeNull();
  });

  it('emits an intent instead of running game logic when a button is pressed', () => {
    const { context, bus } = createContext();
    const onStudio = vi.fn();
    // The primary button is the genie's studio — the game's front door.
    bus.on('ui:studio-requested', onStudio);
    const ui = new UIManager(root, context);
    ui.start();
    bus.emit('state:changed', { from: GameStateId.Boot, to: GameStateId.Menu });

    root.querySelector<HTMLButtonElement>('.menu__button--primary')?.click();

    expect(onStudio).toHaveBeenCalledTimes(1);
  });

  it('shows the blocking reason on an unsupported device', () => {
    const { context, bus } = createContext({ ...capableDevice, immersiveAR: false });
    const ui = new UIManager(root, context);
    ui.start();

    bus.emit('state:changed', { from: GameStateId.Boot, to: GameStateId.Unsupported });

    expect(root.querySelector('.message__text')?.textContent).toContain('الواقع المعزز');
  });

  it('shows the live frame rate from perf samples, without measuring anything itself', () => {
    const { context, bus } = createContext();
    const ui = new UIManager(root, context);
    ui.start();
    bus.emit('state:changed', { from: GameStateId.Menu, to: GameStateId.Preview });

    bus.emit('perf:sample', { fps: 58, frameMs: 17.2, cpuMs: 6.4 });

    // The frame period is 1000 / fps and says nothing new; what the HUD shows
    // beside the rate is how much of each frame was our own work.
    expect(root.querySelector('.hud__fps')?.textContent).toBe('58 fps · 6.4 ms js');
  });

  it('stops updating the frame rate once the preview screen is replaced', () => {
    const { context, bus } = createContext();
    const ui = new UIManager(root, context);
    ui.start();
    bus.emit('state:changed', { from: GameStateId.Menu, to: GameStateId.Preview });
    bus.emit('state:changed', { from: GameStateId.Preview, to: GameStateId.Menu });

    bus.emit('perf:sample', { fps: 58, frameMs: 17.2, cpuMs: 6.4 });

    expect(root.querySelector('.hud__fps')).toBeNull();
    expect(bus.listenerCount('perf:sample')).toBe(0);
  });

  it('renders notices as a toast', () => {
    const { context, bus } = createContext();
    const ui = new UIManager(root, context);
    ui.start();

    bus.emit('app:notice', { message: 'مرحبا', tone: 'info' });

    expect(root.querySelector('.toast')?.textContent).toBe('مرحبا');
  });

  it('detaches from the DOM and the bus on dispose', () => {
    const { context, bus } = createContext();
    const ui = new UIManager(root, context);
    ui.start();

    ui.dispose();
    bus.emit('state:changed', { from: GameStateId.Boot, to: GameStateId.Menu });

    expect(root.children).toHaveLength(0);
  });
});
