import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { ENGINE_LABELS, readHearingEngine } from '@/voice/hearingPreference';
import { MenuScreen } from './MenuScreen';

/**
 * The start page, and the one control on it that is not for the child.
 *
 * The two recognisers are different trades rather than better and worse — see
 * `hearingPreference` — so which one to run is an adult's decision, made here
 * and remembered.
 */
function mount(
  capabilities: Record<string, boolean> = {
    webgl: true,
    webxr: true,
    immersiveAR: true,
    speechRecognition: true,
    secureContext: true,
  },
): { root: HTMLElement; screen: MenuScreen } {
  const screen = new MenuScreen();
  const root = screen.mount({
    bus: new EventBus<GameEvents>(),
    capabilities,
  } as unknown as GameContext);
  return { root, screen };
}

const drawer = (root: HTMLElement): HTMLDetailsElement =>
  root.querySelector('.settings') as HTMLDetailsElement;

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

/**
 * The page a child opens, and what it does not put in front of them.
 */
describe('the start page keeps the adult controls out of the way', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('folds the device report into a shut drawer', () => {
    const { root, screen } = mount();

    expect(drawer(root).open).toBe(false);
    // Shut, not absent: nothing was taken away, and `<details>` keeps its
    // contents in the document either way.
    expect(drawer(root).contains(root.querySelector('.status'))).toBe(true);
    screen.dispose();
  });

  it('leaves the engine switch out on the page where it can be seen', () => {
    // Asked for as «اريد ان يكون اختيار التعرف على الصوت واضح في الصفحة». It
    // spent a while inside the drawer above on the reasoning that a child
    // should not meet it — but a setting nobody knows exists is not a setting,
    // and this one decides whether every utterance carries a listening tone.
    const { root, screen } = mount();

    const asr = root.querySelector('.asr');
    expect(asr).not.toBeNull();
    expect(drawer(root).contains(asr)).toBe(false);
    screen.dispose();
  });

  it('fills the live half of the switch rather than outlining it', () => {
    // «واضح» is the whole request. A class that only the stylesheet
    // distinguishes is not a state an adult can read, so the test holds the
    // one thing that makes the choice legible: exactly one half is marked.
    const { root, screen } = mount();

    const on = cards(root).filter((c) => c.classList.contains('asr__choice--on'));
    expect(on).toHaveLength(1);
    expect(on[0]!.getAttribute('data-engine')).toBe('server');
    screen.dispose();
  });

  it('says what the chosen side does, and only that side', () => {
    const { root, screen } = mount();
    const detail = (): string => (root.querySelector('.asr__detail') as HTMLElement).textContent!;

    expect(detail()).toBe(ENGINE_LABELS.server.detail);
    card(root, 'device').click();
    // Re-read, not assumed: the line has to follow the switch or it becomes a
    // sentence about an engine that is no longer running.
    expect(detail()).toBe(ENGINE_LABELS.device.detail);
    screen.dispose();
  });

  it('opens itself, and says so, when the device cannot do something', () => {
    // The one moment this page has anything urgent to say is the moment the
    // adult has no reason to go looking for it. A blocked microphone behind a
    // shut drawer is a blocked microphone nobody is told about.
    const { root, screen } = mount({
      webgl: true,
      webxr: true,
      immersiveAR: true,
      speechRecognition: true,
      secureContext: false,
    });

    expect(drawer(root).open).toBe(true);
    expect(drawer(root).classList.contains('settings--alert')).toBe(true);
    expect(root.querySelector('.settings__alert')).not.toBeNull();
    // And the reason, which is the only part that can be acted on.
    expect(root.querySelector('.status__why')?.textContent ?? '').not.toBe('');
    screen.dispose();
  });

  it('marks nothing when there is nothing to mark', () => {
    const { root, screen } = mount();

    expect(root.querySelector('.settings__alert')).toBeNull();
    expect(drawer(root).classList.contains('settings--alert')).toBe(false);
    screen.dispose();
  });

  it('keeps the credits outside the drawer, where the licence needs them', () => {
    // CC-BY asks for attribution wherever the work appears. Behind a
    // disclosure is attribution the licence has to take on trust.
    const { root, screen } = mount();

    const credits = root.querySelector('.credits') as HTMLElement;
    expect(credits).not.toBeNull();
    expect(drawer(root).contains(credits)).toBe(false);
    screen.dispose();
  });

  it('offers things to do, and no rendering modes', () => {
    // «معاينة ثلاثية الأبعاد» is gone: `App` already falls back to the flat
    // world from the ordinary play button — see `App.test.ts`.
    const { root, screen } = mount();

    const labels = [...root.querySelectorAll('.menu__label')].map((n) => n.textContent ?? '');
    expect(labels).not.toContain('معاينة ثلاثية الأبعاد');
    expect(labels).toContain('العب مع الكلب');
    // And the slot kept on purpose, as a placeholder rather than a lie.
    expect(labels).toContain('المهمّات');
    screen.dispose();
  });
});
