import { describe, expect, it } from 'vitest';
import { GameState, GameStateId } from './GameState';

describe('GameState', () => {
  it('starts in boot', () => {
    expect(new GameState().value).toBe(GameStateId.Boot);
  });

  it('applies a legal transition and reports it', () => {
    const state = new GameState();

    const change = state.transitionTo(GameStateId.Menu);

    expect(change).toEqual({ from: GameStateId.Boot, to: GameStateId.Menu });
    expect(state.is(GameStateId.Menu)).toBe(true);
  });

  it('rejects an illegal transition without changing state', () => {
    const state = new GameState();

    const change = state.transitionTo(GameStateId.Playing);

    expect(change).toBeUndefined();
    expect(state.value).toBe(GameStateId.Boot);
  });

  it('walks the full happy path boot -> menu -> starting -> scanning -> playing', () => {
    const state = new GameState();
    const path = [
      GameStateId.Menu,
      GameStateId.Starting,
      GameStateId.Scanning,
      GameStateId.Playing,
    ];

    for (const next of path) {
      expect(state.transitionTo(next)).toBeDefined();
    }

    expect(state.value).toBe(GameStateId.Playing);
  });

  it('opens the 3D preview from the menu and returns from it', () => {
    const state = new GameState();
    state.transitionTo(GameStateId.Menu);

    expect(state.transitionTo(GameStateId.Preview)).toBeDefined();
    expect(state.transitionTo(GameStateId.Menu)).toBeDefined();
  });

  it('allows the preview to hand over to an AR session', () => {
    const state = new GameState();
    state.transitionTo(GameStateId.Menu);
    state.transitionTo(GameStateId.Preview);

    expect(state.canTransitionTo(GameStateId.Starting)).toBe(true);
  });

  it('can always return to the menu from an error', () => {
    const state = new GameState();
    state.transitionTo(GameStateId.Menu);
    state.transitionTo(GameStateId.Starting);
    state.transitionTo(GameStateId.Error);

    expect(state.canTransitionTo(GameStateId.Menu)).toBe(true);
  });
});
