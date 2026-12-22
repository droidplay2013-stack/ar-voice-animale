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

/**
 * The board section, which is a demonstration and says so.
 *
 * **It used to be a switch, and the switch was the bug.** It chose what the
 * running game listened to, and the one round where a board answered that
 * question cost a laptop its letter — inflating with nobody speaking — and a
 * phone the separation of its four effects. The game hears the phone's
 * microphone, always; this section connects a real board to the bench below it
 * and changes nothing else. «فقط اعتمد على المايك في العمل الرسمي».
 */
describe('the board section on the start page', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('says in words that the game hears the microphone', () => {
    // The first thing read, before any button: an adult must not be able to
    // conclude from this section that it decides what the child's game hears.
    const { screen, root } = mount();
    const text = (root.querySelector('.asr--board') as HTMLElement).textContent ?? '';

    expect(text).toContain('ميكروفون الجهاز');
    expect(text).toContain('لا يغيّر ما تسمعه اللعبة');
    screen.dispose();
  });

  it('offers no switch at all, because there is nothing to switch', () => {
    const { screen, root } = mount();

    // The three-way radiogroup is gone, and with it every way to ask the game
    // to listen to something else.
    expect(root.querySelector('.asr__choices--three')).toBeNull();
    expect(root.querySelector('[data-source]')).toBeNull();
    expect(root.querySelector('.asr__pair')).not.toBeNull();
    screen.dispose();
  });

  it('does not claim a board when Web Serial refused to give one', async () => {
    // A refusal is an answer, not a fault. Nothing is written, and the line
    // underneath says what the bench is running instead.
    const { screen, root } = mount();
    const pair = root.querySelector('.asr__pair') as HTMLButtonElement;

    pair.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(localStorage.getItem('ar-voice-animals:room-sense')).toBeNull();
    expect(pair.textContent).toBe('وصل أردوينو عبر USB');
    screen.dispose();
  });

  it('says which board the bench is running on', () => {
    const { screen, root } = mount();
    const board = root.querySelector('.asr--board') as HTMLElement;
    const detail = [...board.querySelectorAll('.asr__detail')].at(-1) as HTMLElement;

    expect(detail.textContent).toContain('حساب السكتش');
    screen.dispose();
  });

  it('shows how to wire one, since the drawing alone is not instructions', () => {
    const { screen, root } = mount();
    const wiring = root.querySelector('.asr__wiring') as HTMLElement;

    for (const pin of ['5V', 'GND', 'A0', 'D0']) {
      expect(wiring.textContent, pin).toContain(pin);
    }
    screen.dispose();
  });

  it('keeps it in the device report, not above the modes', () => {
    // It is for an adult who has a board, so it belongs where the rest of what
    // this particular machine can and cannot do already is.
    const { screen, root } = mount();
    const report = root.querySelector('.settings__body') as HTMLElement;

    expect(report).not.toBeNull();
    expect(report.querySelector('.asr__pair')).not.toBeNull();
    screen.dispose();
  });
});
