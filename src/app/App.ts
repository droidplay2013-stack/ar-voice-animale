import { EventBus } from '@/core/EventBus';
import { ConsoleSink, Logger } from '@/core/Logger';
import { Ticker } from '@/core/Ticker';
import { DisposableStore } from '@/core/Disposable';
import type { Disposable } from '@/core/Disposable';
import type { GameEvents } from '@/core/events/GameEvents';
import { gameConfig } from '@/config/gameConfig';
import { describeArBlocker, detectCapabilities } from '@/platform/Capabilities';
import { startFresh } from '@/platform/freshStart';
import { ARManager } from '@/ar/ARManager';
import { UIManager } from '@/ui/UIManager';
import { Game } from './Game';
import type { GameContext, GameEventBus } from './GameContext';
import { GameState, GameStateId } from './GameState';

export interface AppOptions {
  /** Loads the page again. Left out, a failure stays on the error screen. */
  readonly reload?: () => void;
}

/**
 * Composition root. The only place that constructs subsystems and wires them
 * together; everything below it receives its dependencies and talks over the bus.
 */
export class App implements Disposable {
  private readonly logger: Logger;
  private readonly bus: GameEventBus;
  private readonly ticker: Ticker;
  private readonly state = new GameState();
  private readonly resources = new DisposableStore();
  private context?: GameContext;
  private ui?: UIManager;
  private game?: Game;
  /** Last reported AR tracking fact, so resuming knows which state to return to. */
  /**
   * The element WebXR composites over the camera, and the only one it will.
   *
   * Exposed so development tools can mount **inside** it. Anything outside is
   * simply not on screen in AR — which is where the calibration panel was, and
   * why sizes could be judged everywhere except the one place they matter.
   */
  private overlay: HTMLElement | undefined;

  get overlayRoot(): HTMLElement | undefined {
    return this.overlay;
  }

  private tracking = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: AppOptions = {},
  ) {
    this.logger = Logger.create(gameConfig.logLevel, new ConsoleSink());
    this.bus = new EventBus<GameEvents>((event, error) => {
      this.logger.child('EventBus').error(`handler for "${String(event)}" threw`, error);
    });
    // **Three standing facts, not three moments.** All are announced while a
    // mode is opening, which is strictly before the screen that needs them is
    // built — `state:changed` is emitted after `startAR` resolves. See
    // `EventBus.remember` for what that cost.
    //
    // `guide:phase` is here because the chip that asks a child to speak now
    // lives exactly as long as their turn does, and a screen that opened in the
    // middle of a turn would otherwise have no way to know there was one.
    this.bus.remember('voice:listening-changed', 'voice:availability', 'guide:phase');
    this.ticker = new Ticker();
  }

  /**
   * The application's event surface. `App` is the only thing that owns the bus;
   * exposing it read-only lets the page (or a test) watch what the game reports
   * without being able to reach into a subsystem.
   */
  get events(): GameEventBus {
    return this.bus;
  }

  async start(): Promise<void> {
    const capabilities = await detectCapabilities();
    this.logger.info('capabilities', capabilities);

    const context: GameContext = {
      bus: this.bus,
      logger: this.logger,
      ticker: this.ticker,
      config: gameConfig,
      capabilities,
    };
    this.context = context;

    const { stageLayer, uiLayer } = this.createLayers();
    this.ui = this.resources.add(new UIManager(uiLayer, context));
    // The UI layer doubles as the AR DOM overlay: in a session the browser
    // composites exactly this element over the camera feed, which is what lets
    // the HUD stay plain HTML instead of becoming 3D geometry.
    this.overlay = uiLayer;
    const ar = this.resources.add(new ARManager(context, { overlayRoot: uiLayer }));
    this.game = this.resources.add(new Game(context, stageLayer, ar));

    this.registerIntentHandlers();

    this.ui.start();
    this.bus.emit('app:ready', { capabilities });
    this.setState(GameStateId.Menu);
  }

  dispose(): void {
    this.resources.dispose();
    this.ticker.dispose();
    this.bus.clear();
  }

  /**
   * Translates UI intents into state changes. The UI knows nothing about what a
   * button *does*; this is the only place that decides.
   */
  private registerIntentHandlers(): void {
    this.resources.add(this.bus.on('ui:play-requested', () => void this.onPlayRequested(false)));
    this.resources.add(this.bus.on('ui:studio-requested', () => void this.onStudioRequested()));
    this.resources.add(this.bus.on('ui:missions-requested', () => void this.onPlayRequested(true)));
    this.resources.add(
      this.bus.on('ui:music-requested', () => void this.onPartyRequested()),
    );
    this.resources.add(
      this.bus.on('ui:english-requested', () => void this.onQuizRequested('english')),
    );
    this.resources.add(
      this.bus.on('ui:arabic-requested', () => void this.onQuizRequested('arabic')),
    );
    this.resources.add(this.bus.on('ui:exit-requested', () => this.onExitRequested()));
    // Straight through rather than awaited: the browser only counts a call as
    // user-initiated while the tap's own task is still running, and an `await`
    // here would put the play on the next one.
    this.resources.add(
      this.bus.on('ui:music-play', ({ url }) => void this.game?.playMusic(url)),
    );
    this.resources.add(
      this.bus.on('ui:music-listen', () => void this.game?.listenForMusic()),
    );
    this.resources.add(this.bus.on('ui:music-stop', () => this.game?.pauseMusic()));

    this.registerSessionHandlers();
  }

  /**
   * The AR facts, translated into states. `ARManager` reports what the browser
   * did; this is the only place that decides what it means for the game.
   */
  private registerSessionHandlers(): void {
    this.resources.add(this.bus.on('ar:session-started', () => this.setState(GameStateId.Scanning)));

    this.resources.add(
      this.bus.on('ar:session-ended', ({ reason }) => {
        this.game?.stop();
        if (reason === 'interrupted') {
          this.notify('انتهت جلسة الواقع المعزّز.', 'info');
        }
        this.setState(GameStateId.Menu);
      }),
    );

    // Tracking is what separates "looking for the room" from "the animal is
    // standing in it"; the HUD reads the state, never the pose.
    this.resources.add(
      this.bus.on('ar:tracking-changed', ({ tracking }) => {
        this.tracking = tracking;
        if (!this.game?.isAR) return;
        // The studio and the party have their own states and do not flip
        // between scanning and playing: the genie is there whether or not the
        // room has been found, and so is the dance floor.
        if (
          this.state.is(GameStateId.Drawing) ||
          this.state.is(GameStateId.Party) ||
          this.state.is(GameStateId.English) ||
          this.state.is(GameStateId.Arabic)
        ) {
          return;
        }
        this.setState(tracking ? GameStateId.Playing : GameStateId.Scanning);
      }),
    );

    // Backgrounded by the notification shade or the app switcher: frames stop
    // arriving, so the game must not pretend it is still being played.
    this.resources.add(
      this.bus.on('ar:visibility-changed', ({ visible }) => {
        if (!this.game?.isAR) return;
        // Remembered before pausing, so coming back returns to the mode the
        // child was actually in rather than to the animal's.
        const returnTo = this.state.is(GameStateId.Drawing)
          ? GameStateId.Drawing
          : this.state.is(GameStateId.Party)
            ? GameStateId.Party
            : this.state.is(GameStateId.English)
              ? GameStateId.English
              : this.state.is(GameStateId.Arabic)
                ? GameStateId.Arabic
                : undefined;
        if (!visible) {
          this.setState(GameStateId.Paused);
          return;
        }
        if (returnTo) {
          this.setState(returnTo);
          return;
        }
        // Coming back is not the same as starting over: the device usually
        // still knows the room, so the scanning hint would be a lie.
        this.setState(this.tracking ? GameStateId.Playing : GameStateId.Scanning);
      }),
    );
  }

  /**
   * PLAY means "put the animal in my room". Everything that stops that from
   * happening — an old browser, a refused camera, a session that will not
   * open — lands in the 3D preview with an explanation, never on a dead end.
   *
   * The missions are the same dog in the same room, asked for things in order.
   */
  private async onPlayRequested(missions: boolean): Promise<void> {
    if (!this.context || !this.game) return;
    this.game.setMissions(missions);

    if (!this.context.capabilities.webgl) {
      this.logger.warn('no WebGL context available');
      this.setState(GameStateId.Unsupported);
      return;
    }

    const blocker = describeArBlocker(this.context.capabilities);
    if (blocker !== undefined) {
      this.notify(`${blocker} تعرض هنا معاينة ثلاثية الأبعاد.`, 'warn');
      this.startPreview();
      return;
    }

    this.tracking = false;
    this.setState(GameStateId.Starting);
    // No `await` may come before this call: the session request has to reach
    // the browser while the tap that triggered it still counts as a gesture.
    const result = await this.game.startAR();
    if (result.ok) return; // `ar:session-started` has already moved the state

    this.notify(`${result.message} تعرض هنا معاينة ثلاثية الأبعاد.`, 'warn');
    this.startPreview();
  }

  /**
   * The genie's studio. Prefers AR — the whole point is a genie standing in the
   * child's room — but works perfectly well in the flat preview, so a device
   * without AR loses the room and nothing else.
   */
  private async onStudioRequested(): Promise<void> {
    if (!this.context || !this.game) return;
    if (!this.context.capabilities.webgl) {
      this.setState(GameStateId.Unsupported);
      return;
    }

    if (describeArBlocker(this.context.capabilities) === undefined) {
      this.tracking = false;
      this.setState(GameStateId.Starting);
      const result = await this.game.startAR('studio');
      if (result.ok) {
        this.setState(GameStateId.Drawing);
        return;
      }
      this.notify(`${result.message} سنرسم هنا بدل ذلك.`, 'warn');
      this.game.stop();
    }

    try {
      this.game.startPreview('studio');
    } catch (error) {
      this.logger.error('could not open the studio', error);
      this.worldFailed();
      return;
    }
    this.setState(GameStateId.Drawing);
  }

  /**
   * The music party. The same shape as the studio: AR when the device has it,
   * the flat preview when it does not, and never a dead end either way.
   */
  private async onPartyRequested(): Promise<void> {
    if (!this.context || !this.game) return;
    if (!this.context.capabilities.webgl) {
      this.setState(GameStateId.Unsupported);
      return;
    }

    if (describeArBlocker(this.context.capabilities) === undefined) {
      this.tracking = false;
      this.setState(GameStateId.Starting);
      const result = await this.game.startAR('party');
      if (result.ok) {
        this.setState(GameStateId.Party);
        return;
      }
      this.notify(`${result.message} سنرقص هنا بدل ذلك.`, 'warn');
      this.game.stop();
    }

    try {
      this.game.startPreview('party');
    } catch (error) {
      this.logger.error('could not open the party', error);
      this.worldFailed();
      return;
    }
    this.setState(GameStateId.Party);
  }

  /**
   * A letter quiz, in either alphabet.
   *
   * Same shape as the studio: AR when the device has it, the flat preview when
   * it does not, and never a dead end either way. One method rather than two,
   * because the alphabet is the only thing that differs.
   */
  private async onQuizRequested(alphabet: 'english' | 'arabic'): Promise<void> {
    if (!this.context || !this.game) return;
    if (!this.context.capabilities.webgl) {
      this.setState(GameStateId.Unsupported);
      return;
    }

    const state = alphabet === 'arabic' ? GameStateId.Arabic : GameStateId.English;

    if (describeArBlocker(this.context.capabilities) === undefined) {
      this.tracking = false;
      this.setState(GameStateId.Starting);
      const result = await this.game.startAR(alphabet);
      if (result.ok) {
        this.setState(state);
        return;
      }
      this.notify(`${result.message} سنتعلّم هنا بدل ذلك.`, 'warn');
      this.game.stop();
    }

    try {
      this.game.startPreview(alphabet);
    } catch (error) {
      this.logger.error(`could not open the ${alphabet} quiz`, error);
      this.worldFailed();
      return;
    }
    this.setState(state);
  }

  /** No world could be built. See `startFresh` for why the page starts over. */
  private worldFailed(): void {
    const { reload } = this.options;
    if (reload && startFresh({ reload })) return;
    this.setState(GameStateId.Error);
  }

  /** The explicit 3D preview, for devices without AR and for testing on a desktop. */
  private startPreview(): void {
    if (!this.game) return;
    try {
      this.game.startPreview();
    } catch (error) {
      this.logger.error('could not start the world', error);
      this.worldFailed();
      return;
    }
    this.setState(GameStateId.Preview);
  }

  /**
   * Leaving AR goes through the browser: ask the session to end and let the
   * `ar:session-ended` handler above tear the world down, so the exit path is
   * the same whether the child pressed our button or the system's.
   */
  private onExitRequested(): void {
    // «إعادة المحاولة» on the error screen: a press may always load again.
    if (this.state.is(GameStateId.Error) && this.options.reload) {
      this.options.reload();
      return;
    }
    if (this.game?.isAR) {
      void this.game.endAR();
      return;
    }
    this.game?.stop();
    this.setState(GameStateId.Menu);
  }

  /**
   * Two sibling layers: the renderer owns the canvas in `stageLayer`, the
   * UI owns everything in `uiLayer`. Neither reaches into the other's element.
   */
  private createLayers(): { stageLayer: HTMLElement; uiLayer: HTMLElement } {
    const stageLayer = document.createElement('div');
    stageLayer.className = 'stage-layer';
    const uiLayer = document.createElement('div');
    uiLayer.className = 'ui-layer';

    this.root.replaceChildren(stageLayer, uiLayer);
    this.resources.addFn(() => this.root.replaceChildren());
    return { stageLayer, uiLayer };
  }

  private notify(message: string, tone: 'info' | 'warn'): void {
    this.bus.emit('app:notice', { message, tone });
  }

  /** Single funnel for state changes so every transition is logged and broadcast. */
  private setState(next: GameStateId): void {
    // Re-entering the state you are already in is a no-op, not a bug: several
    // AR facts legitimately confirm the same state.
    if (this.state.is(next)) return;
    const change = this.state.transitionTo(next);
    if (!change) {
      this.logger.warn(`illegal transition ${this.state.value} -> ${next}`);
      return;
    }
    this.logger.debug(`state ${change.from} -> ${change.to}`);
    this.bus.emit('state:changed', change);
  }
}
