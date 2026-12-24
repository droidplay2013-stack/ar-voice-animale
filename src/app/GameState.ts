/**
 * High-level phases the application can be in. This is the only place that
 * decides what "the game is running" means; UI and subsystems react to changes,
 * they never infer state from each other.
 */
export enum GameStateId {
  /** Bootstrapping: checking device capabilities, loading config. */
  Boot = 'boot',
  /** Main menu (PLAY / MISSIONS / MUSIC PARTY). */
  Menu = 'menu',
  /**
   * The 3D world runs without AR: the animal stands on a virtual platform.
   * Used as the phase-1 deliverable, and kept afterwards as the graceful
   * fallback for devices that cannot start an AR session.
   */
  Preview = 'preview',
  /** AR session requested, waiting for the browser and the user's permission. */
  Starting = 'starting',
  /** Camera is live, looking for a surface to place the animal on. */
  Scanning = 'scanning',
  /** Animal is placed; voice and commands are active. */
  Playing = 'playing',
  /**
   * The genie's studio: it asks, the child chooses, it draws. Reached from the
   * menu and left back to it, in AR or in the flat preview alike.
   */
  Drawing = 'drawing',
  /**
   * The music party: a floor of light, the genie dancing on it, and the magic
   * dust turned into notes. Reached from the menu like the studio, and in AR or
   * the flat preview alike.
   */
  Party = 'party',
  /**
   * The English quiz: the genie draws a letter in dust and the child names it.
   * The studio's loop turned around — recall rather than recognition.
   */
  English = 'english',
  /**
   * The Arabic letter quiz. The same loop as `English` with a different
   * alphabet, but a state of its own so the HUD and the back button know which
   * lesson the child is in.
   */
  Arabic = 'arabic',
  /** Session interrupted (app backgrounded, XR session paused). */
  Paused = 'paused',
  /** Device or browser cannot run the AR experience at all. */
  Unsupported = 'unsupported',
  /** Recoverable failure; the UI offers a retry back to Menu. */
  Error = 'error',
}

const TRANSITIONS: Readonly<Record<GameStateId, readonly GameStateId[]>> = Object.freeze({
  [GameStateId.Boot]: [GameStateId.Menu, GameStateId.Unsupported, GameStateId.Error],
  [GameStateId.Menu]: [
    GameStateId.Starting,
    GameStateId.Preview,
    GameStateId.Drawing,
    GameStateId.Party,
    GameStateId.English,
    GameStateId.Arabic,
    GameStateId.Unsupported,
    GameStateId.Error,
  ],
  [GameStateId.Drawing]: [GameStateId.Menu, GameStateId.Paused, GameStateId.Error],
  [GameStateId.Party]: [GameStateId.Menu, GameStateId.Paused, GameStateId.Error],
  [GameStateId.English]: [GameStateId.Menu, GameStateId.Paused, GameStateId.Error],
  [GameStateId.Arabic]: [GameStateId.Menu, GameStateId.Paused, GameStateId.Error],
  [GameStateId.Preview]: [
    GameStateId.Menu,
    GameStateId.Starting,
    GameStateId.Drawing,
    GameStateId.Party,
    GameStateId.English,
    GameStateId.Arabic,
    GameStateId.Paused,
    GameStateId.Error,
  ],
  [GameStateId.Starting]: [
    GameStateId.Scanning,
    GameStateId.Drawing,
    GameStateId.Party,
    GameStateId.English,
    GameStateId.Arabic,
    GameStateId.Preview,
    GameStateId.Menu,
    GameStateId.Error,
  ],
  // `Drawing` is reachable from `Scanning` because opening the studio in AR
  // passes through the ordinary session states first: the session announces
  // itself as scanning, and only then does the studio take the floor.
  [GameStateId.Scanning]: [
    GameStateId.Playing,
    GameStateId.Drawing,
    GameStateId.Party,
    GameStateId.English,
    GameStateId.Arabic,
    // The session opened but could not be bound to the renderer: the game falls
    // back to the flat preview without a detour through the menu.
    GameStateId.Preview,
    GameStateId.Menu,
    GameStateId.Paused,
    GameStateId.Error,
  ],
  [GameStateId.Playing]: [GameStateId.Scanning, GameStateId.Paused, GameStateId.Menu, GameStateId.Error],
  [GameStateId.Paused]: [
    GameStateId.Playing,
    GameStateId.Scanning,
    GameStateId.Preview,
    GameStateId.Drawing,
    GameStateId.Party,
    GameStateId.English,
    GameStateId.Arabic,
    GameStateId.Menu,
    GameStateId.Error,
  ],
  [GameStateId.Unsupported]: [GameStateId.Menu],
  [GameStateId.Error]: [GameStateId.Menu, GameStateId.Unsupported],
});

export interface StateChange {
  readonly from: GameStateId;
  readonly to: GameStateId;
}

/**
 * Guarded state machine. Illegal transitions are rejected rather than silently
 * applied, which keeps bugs like "voice started while still in the menu" impossible.
 */
export class GameState {
  private current: GameStateId = GameStateId.Boot;

  get value(): GameStateId {
    return this.current;
  }

  is(state: GameStateId): boolean {
    return this.current === state;
  }

  canTransitionTo(next: GameStateId): boolean {
    return TRANSITIONS[this.current].includes(next);
  }

  /** Returns the change if it was applied, or `undefined` if the transition is illegal. */
  transitionTo(next: GameStateId): StateChange | undefined {
    if (!this.canTransitionTo(next)) return undefined;
    const change: StateChange = { from: this.current, to: next };
    this.current = next;
    return change;
  }
}
