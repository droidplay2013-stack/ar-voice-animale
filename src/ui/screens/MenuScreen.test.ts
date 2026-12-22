import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { ENGINE_LABELS, readHearingEngine } from '@/voice/hearingPreference';
import { SOURCE_LABELS, readRoomSenseSource } from '@/audio/roomSensePreference';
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
    // The effects switch probes Web Serial on a click, and that path reports
    // what it found. A screen mounted without a logger would throw there.
    logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
  } as unknown as GameContext);
  return { root, screen };
}

const report = (root: HTMLElement): HTMLElement =>
  root.querySelector('.settings') as HTMLElement;

const cards = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll('.asr__choice[data-engine]')] as HTMLElement[];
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

  it('leaves the device report open, with nothing to press to read it', () => {
    // «حالة الجهاز ابقها مفتوحة بدون مربع منسدل». It was a `<details>`
    // that opened only on trouble, so on a working phone the adult saw one
    // word and had to guess a tap would tell them whether the microphone was
    // allowed.
    const { root, screen } = mount();

    const section = report(root);
    expect(section.tagName).toBe('SECTION');
    expect(section.querySelector('summary')).toBeNull();
    expect(root.querySelector('details')).toBeNull();
    // And the rows themselves are there, not merely reachable.
    expect(section.contains(root.querySelector('.status'))).toBe(true);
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
    expect(report(root).contains(asr)).toBe(false);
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

  it('marks the report, and says why, when the device cannot do something', () => {
    // Nothing has to open itself any more, but a red mark beside the heading
    // is still read before three rows of grey text are.
    const { root, screen } = mount({
      webgl: true,
      webxr: true,
      immersiveAR: true,
      speechRecognition: true,
      secureContext: false,
    });

    expect(report(root).classList.contains('settings--alert')).toBe(true);
    expect(root.querySelector('.settings__alert')).not.toBeNull();
    // And the reason, which is the only part that can be acted on.
    expect(root.querySelector('.status__why')?.textContent ?? '').not.toBe('');
    screen.dispose();
  });

  it('marks nothing when there is nothing to mark', () => {
    const { root, screen } = mount();

    expect(root.querySelector('.settings__alert')).toBeNull();
    expect(report(root).classList.contains('settings--alert')).toBe(false);
    screen.dispose();
  });

  it('keeps the credits outside the report, where the licence needs them', () => {
    // CC-BY asks for attribution wherever the work appears, and not folded in
    // with a technical readout.
    const { root, screen } = mount();

    const credits = root.querySelector('.credits') as HTMLElement;
    expect(credits).not.toBeNull();
    expect(report(root).contains(credits)).toBe(false);
    screen.dispose();
  });

  it('offers things to do, and no rendering modes', () => {
    // «معاينة ثلاثية الأبعاد» is gone: `App` already falls back to the flat
    // world from the ordinary play button — see `App.test.ts`.
    const { root, screen } = mount();

    const labels = [...root.querySelectorAll('.menu__label')].map((n) => n.textContent ?? '');
    expect(labels).not.toContain('معاينة ثلاثية الأبعاد');
    expect(labels).toContain('كلّم الكلب');
    // And the slot kept on purpose, as a placeholder rather than a lie.
    expect(labels).toContain('المهمّات');
    screen.dispose();
  });
});

/**
 * The second switch: where the *effects* are heard.
 *
 * A different question from the one above, and on Android the two interact —
 * the browser will not give `SpeechRecognition` and `getUserMedia` the
 * microphone at once, so with the on-device speech engine the phone cannot
 * hear a whistle at all. A board is the way out of that, and the switch is
 * how an adult says they have one.
 */
describe('choosing where the effects are heard', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  const sources = (root: HTMLElement): HTMLElement[] =>
    [...root.querySelectorAll('.asr__choice[data-source]')] as HTMLElement[];
  const source = (root: HTMLElement, which: string): HTMLElement =>
    root.querySelector(`.asr__choice[data-source="${which}"]`) as HTMLElement;

  it('offers the three sources and names what each one runs', () => {
    const { root, screen } = mount();

    expect(sources(root)).toHaveLength(3);
    expect(source(root, 'phone').textContent).toContain('Web Audio API');
    expect(source(root, 'board').textContent).toContain('Web Serial API');
    expect(source(root, 'simulated').textContent).toContain('FakeTransport');
    screen.dispose();
  });

  it('starts on the phone, which is the one that needs nothing of anybody', () => {
    const { root, screen } = mount();

    expect(readRoomSenseSource()).toBe('phone');
    const on = sources(root).filter((c) => c.classList.contains('asr__choice--on'));
    expect(on).toHaveLength(1);
    expect(on[0]!.getAttribute('data-source')).toBe('phone');
    screen.dispose();
  });

  it('remembers the simulated board, which needs no permission to pick', () => {
    const { root, screen } = mount();

    source(root, 'simulated').click();

    expect(readRoomSenseSource()).toBe('simulated');
    expect(source(root, 'simulated').classList.contains('asr__choice--on')).toBe(true);
    expect(source(root, 'phone').classList.contains('asr__choice--on')).toBe(false);
    screen.dispose();
  });

  it('does not claim a board when Web Serial refused to give one', async () => {
    // The decisive guard. There is no Web Serial in a test DOM, so picking the
    // board is refused — and a switch that moved anyway would leave the game
    // listening to a board that is not there, which is silence with no
    // explanation. The choice must stay where it was.
    const { root, screen } = mount();

    source(root, 'board').click();
    await Promise.resolve();
    await Promise.resolve();

    expect(readRoomSenseSource()).toBe('phone');
    expect(source(root, 'board').classList.contains('asr__choice--on')).toBe(false);
    expect(source(root, 'phone').classList.contains('asr__choice--on')).toBe(true);
    screen.dispose();
  });

  it('says so, where the choice was made, when no board was picked', () => {
    const { root, screen } = mount();
    const line = (): string =>
      (root.querySelectorAll('.asr__detail')[1] as HTMLElement).textContent ?? '';

    expect(line()).toBe(SOURCE_LABELS.phone.detail);
    source(root, 'board').click();
    return Promise.resolve()
      .then(() => Promise.resolve())
      .then(() => {
        // Not the board's own description either: that sentence reads as a
        // board that is working, which is the opposite of what happened.
        expect(line()).not.toBe(SOURCE_LABELS.phone.detail);
        expect(line()).not.toBe(SOURCE_LABELS.board.detail);
        expect(line()).toContain('لم تُختَر');
        screen.dispose();
      });
  });

  it('says what the chosen source does, and only that one', async () => {
    const { root, screen } = mount();
    const line = (): string =>
      (root.querySelectorAll('.asr__detail')[1] as HTMLElement).textContent ?? '';

    expect(line()).toBe(SOURCE_LABELS.phone.detail);
    source(root, 'simulated').click();
    expect(line()).toBe(SOURCE_LABELS.simulated.detail);
    screen.dispose();
  });

  it('does not tick a setting a refusing storage never kept', () => {
    // A private-browsing storage throws on write. The switch must repaint from
    // what was read back, not from what was asked for, or the adult is shown a
    // board that the next session will not remember — and silence they were
    // told to expect from a microphone they did not choose.
    const { root, screen } = mount();
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function refuse(): never {
      throw new Error('storage is full');
    };
    try {
      source(root, 'simulated').click();
    } finally {
      Storage.prototype.setItem = real;
    }

    expect(readRoomSenseSource()).toBe('phone');
    expect(source(root, 'simulated').classList.contains('asr__choice--on')).toBe(false);
    expect(source(root, 'phone').classList.contains('asr__choice--on')).toBe(true);
    screen.dispose();
  });

  it('keeps it in the device report, not above the modes', () => {
    // The hearing switch was asked to be above the modes because every mode
    // runs through it. This one is for an adult who owns a board, so it
    // belongs with the rest of what this machine can and cannot do.
    const { root, screen } = mount();

    const report = root.querySelector('.settings') as HTMLElement;
    expect(report.contains(source(root, 'board'))).toBe(true);
    // And the hearing switch is still not in there.
    expect(report.querySelector('.asr__choice[data-engine]')).toBeNull();
    screen.dispose();
  });
});
