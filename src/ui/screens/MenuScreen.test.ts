import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { readHearingEngine } from '@/voice/hearingPreference';
import { MenuScreen } from './MenuScreen';

/**
 * The start page, and the one control on it that is not for the child.
 *
 * The two recognisers are different trades rather than better and worse — see
 * `hearingPreference` — so which one to run is an adult's decision, made here
 * and remembered.
 */
function mount(): { root: HTMLElement; screen: MenuScreen } {
  const screen = new MenuScreen();
  const root = screen.mount({
    bus: new EventBus<GameEvents>(),
    capabilities: { webgl: true, xr: true, speech: true, secureContext: true },
  } as unknown as GameContext);
  return { root, screen };
}

const cards = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll('.asr__choice')] as HTMLElement[];
const card = (root: HTMLElement, engine: string): HTMLElement =>
  root.querySelector(`.asr__choice[data-engine="${engine}"]`) as HTMLElement;

describe('choosing how the game hears, from the start page', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('offers both engines and names what each one runs', () => {
    const { root, screen } = mount();

    expect(cards(root)).toHaveLength(2);
    // Named in engineering terms rather than «سريع» and «دقيق», which would be
    // a guess dressed as a fact.
    expect(card(root, 'server').textContent).toContain('Scribe');
    expect(card(root, 'device').textContent).toContain('Web Speech API');
    screen.dispose();
  });

  it('shows the server engine as the one in use, before anything is chosen', () => {
    const { root, screen } = mount();

    expect(card(root, 'server').classList.contains('asr__choice--on')).toBe(true);
    expect(card(root, 'device').classList.contains('asr__choice--on')).toBe(false);
    screen.dispose();
  });

  it('keeps the choice, and moves the tick to it', () => {
    const { root, screen } = mount();

    card(root, 'device').click();

    expect(readHearingEngine()).toBe('device');
    expect(card(root, 'device').classList.contains('asr__choice--on')).toBe(true);
    expect(card(root, 'server').classList.contains('asr__choice--on')).toBe(false);
    expect(card(root, 'device').getAttribute('aria-checked')).toBe('true');
    screen.dispose();
  });

  it('opens on the choice made last time', () => {
    const first = mount();
    card(first.root, 'device').click();
    first.screen.dispose();

    const { root, screen } = mount();

    expect(card(root, 'device').classList.contains('asr__choice--on')).toBe(true);
    screen.dispose();
  });
});
