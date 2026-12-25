import { rememberMission } from '@/missions/missionProgress';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { DEFAULT_ENGINE, ENGINE_LABELS, readHearingEngine } from '@/voice/hearingPreference';
import { chooseRoomSense } from '@/audio/chooseRoomSense';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { MicLevel } from '@/audio/MicLevel';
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
    expect(card(root, 'server').textContent).toContain('ElevenLabs');
    expect(card(root, 'device').textContent).toContain('Web Speech API');
    screen.dispose();
  });

  it('puts the local engine first, and starts the highlight under it', () => {
    // Two facts that only mean anything together. The highlight is one pane that
    // rests under the first choice and slides to the second, so a stylesheet
    // still naming the old second choice lights up the engine that is *off*.
    const { root, screen } = mount();
    expect(cards(root).map((each) => each.getAttribute('data-engine'))).toEqual([
      'device',
      'server',
    ]);

    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');
    const slides = [...css.matchAll(/^\.asr__choices\[data-live='(\w+)'\]::before/gm)];
    expect(slides.map((rule) => rule[1])).toEqual(['server']);
    screen.dispose();
  });

  it('shows the default engine as the one in use, before anything is chosen', () => {
    // **Which one is the default is not this file's business.** It was written
    // as «the server engine», which was true and then was not: the default is
    // now the browser's own, for cost. What this screen owes is that the switch
    // shows whichever one is actually running — so it reads the default rather
    // than naming it.
    const { root, screen } = mount();
    const other = DEFAULT_ENGINE === 'server' ? 'device' : 'server';

    expect(card(root, DEFAULT_ENGINE).classList.contains('asr__choice--on')).toBe(true);
    expect(card(root, other).classList.contains('asr__choice--on')).toBe(false);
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
    expect(on[0]!.getAttribute('data-engine')).toBe(DEFAULT_ENGINE);
    screen.dispose();
  });

  it('says what the chosen side does, and only that side', () => {
    const { root, screen } = mount();
    const detail = (): string => (root.querySelector('.asr__detail') as HTMLElement).textContent!;

    const other = DEFAULT_ENGINE === 'server' ? 'device' : 'server';

    expect(detail()).toBe(ENGINE_LABELS[DEFAULT_ENGINE].detail);
    card(root, other).click();
    // Re-read, not assumed: the line has to follow the switch or it becomes a
    // sentence about an engine that is no longer running.
    expect(detail()).toBe(ENGINE_LABELS[other].detail);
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

  it('shows the stars a child has earned, and no empty tally before that', () => {
    const before = mount();
    expect(before.root.querySelector('.menu__stars')).toBeNull();
    before.screen.dispose();

    rememberMission('lively');
    const after = mount();
    expect(after.root.querySelector('.menu__stars')?.textContent).toBe('⭐ 2');
    after.screen.dispose();
    localStorage.clear();
  });

  it('offers things to do, and no rendering modes', () => {
    // «معاينة ثلاثية الأبعاد» is gone: `App` already falls back to the flat
    // world from the ordinary play button — see `App.test.ts`.
    const { root, screen } = mount();

    const labels = [...root.querySelectorAll('.menu__label')].map((n) => n.textContent ?? '');
    expect(labels).not.toContain('معاينة ثلاثية الأبعاد');
    expect(labels).toContain('العب مع الكلب');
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

  it('offers the three inputs, each named', () => {
    // «اريد للصوت 3 مداخل»: the microphone, a real Uno, and the simulator.
    const { screen, root } = mount();
    const track = root.querySelector('.asr__choices--three') as HTMLElement;
    const found = [...track.querySelectorAll('[data-source]')].map((b) =>
      b.getAttribute('data-source'),
    );

    expect(found).toEqual(['phone', 'board', 'simulated']);
    expect(track.getAttribute('role')).toBe('radiogroup');
    screen.dispose();
  });

  it('keeps the chosen input, and shows what was actually kept', () => {
    const { screen, root } = mount();
    const sim = root.querySelector('[data-source="simulated"]') as HTMLButtonElement;

    sim.click();

    expect(localStorage.getItem('ar-voice-animals:room-sense')).toBe('simulated');
    expect(sim.classList.contains('asr__choice--on')).toBe(true);
    expect(sim.getAttribute('aria-checked')).toBe('true');
    expect(
      (root.querySelector('.asr__choices--three') as HTMLElement).getAttribute('data-live'),
    ).toBe('simulated');
    screen.dispose();
  });

  it('cannot change what the child\'s game hears, whichever input is picked', () => {
    // The guard that matters most in this file. The switch moves the
    // demonstration — the bench, the circuit, the chain — and the game plays on
    // the phone's microphone whatever it says. A board that was allowed to
    // decide the four effects cost a laptop its letter and a phone its effects.
    const { screen, root } = mount();
    const logger = Logger.create(LogLevel.Silent, new MemorySink());

    for (const source of ['phone', 'board', 'simulated']) {
      (root.querySelector(`[data-source="${source}"]`) as HTMLButtonElement).click();
      expect(localStorage.getItem('ar-voice-animals:room-sense'), source).toBe(source);
      expect(chooseRoomSense(logger), source).toBeInstanceOf(MicLevel);
    }
    screen.dispose();
  });

  it('gives each input one thing to do and hides the other two', () => {
    // «اريد تبسيطها». The microphone gets a tick, the board gets a search, and
    // the simulator gets the explanation — and none of them is cluttered with
    // what belongs to another.
    const { screen, root } = mount();
    const own = (what: string): HTMLElement =>
      (root.querySelector(what) as HTMLElement).closest('.asr__extras') as HTMLElement;

    const tick = own('.bench__check');
    const search = own('.asr__pair');
    const picture = own('.chain');

    const pick = (source: string): void =>
      (root.querySelector(`[data-source="${source}"]`) as HTMLButtonElement).click();

    // The microphone is the default, so its tick is the only thing showing.
    expect([tick.hidden, search.hidden, picture.hidden]).toEqual([false, true, true]);

    pick('board');
    expect([tick.hidden, search.hidden, picture.hidden]).toEqual([true, false, true]);

    pick('simulated');
    expect([tick.hidden, search.hidden, picture.hidden]).toEqual([true, true, false]);
    screen.dispose();
  });

  it('keeps the trial away from the microphone, which only needs a tick', () => {
    // A loudness bar and four lamps under the microphone would be a second,
    // heavier way of asking the one question the tick already answers.
    const { screen, root } = mount();
    const trial = (root.querySelector('.bench__run') as HTMLElement).closest(
      '.asr__extras',
    ) as HTMLElement;

    expect(trial.hidden, 'the microphone is the default').toBe(true);

    (root.querySelector('[data-source="board"]') as HTMLButtonElement).click();
    expect(trial.hidden).toBe(false);

    (root.querySelector('[data-source="simulated"]') as HTMLButtonElement).click();
    expect(trial.hidden).toBe(false);

    // And back: the first paint is not the only one that has to be right.
    (root.querySelector('[data-source="phone"]') as HTMLButtonElement).click();
    expect(trial.hidden).toBe(true);
    screen.dispose();
  });

  it('explains the simulator in plain sentences, not in engineering', () => {
    // «بطريقة لطيفة ومفهومة بسيطة»: one idea a line, and the three jumps named
    // in words a parent reads once.
    const { screen, root } = mount();
    const chain = root.querySelector('.chain') as HTMLElement;
    const steps = [...chain.querySelectorAll('.chain__step-text')].map((s) => s.textContent ?? '');

    expect(steps).toHaveLength(3);
    expect(steps[0]).toContain('الميكروفون');
    expect(steps[1]).toContain('الأردوينو');
    expect(steps[2]).toContain('فوفو');
    screen.dispose();
  });

  it('searches for a board on the press, and says so when it finds none', async () => {
    // «فقط عند الضغط يبحث عن الجهاز». A refusal is an answer, not a fault:
    // nothing is written and nothing is claimed.
    const { screen, root } = mount();
    const search = root.querySelector('.asr__pair') as HTMLButtonElement;
    const found = root.querySelector('.asr__found') as HTMLElement;

    expect(search.textContent).toBe('ابحث عن اللوحة');

    search.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(localStorage.getItem('ar-voice-animals:room-sense')).toBeNull();
    expect(found.textContent).toContain('لا لوحة');
    screen.dispose();
  });

  it('says what the chosen input actually is, one line at a time', () => {
    // Both details at once was two paragraphs of engineering prose on a page a
    // child opens, and the adult still had to work out which half was live.
    const { screen, root } = mount();
    const detail = root.querySelector('.asr--board .asr__detail') as HTMLElement;
    const first = detail.textContent ?? '';

    (root.querySelector('[data-source="simulated"]') as HTMLButtonElement).click();

    expect(detail.textContent).not.toBe(first);
    expect(detail.textContent).toContain('حساب اللوحة');
    screen.dispose();
  });

  it('still shows how to wire one, in the drawing where it belongs', () => {
    // The paragraph of wiring prose went; the circuit it described stayed. It
    // moved under the simulator with the rest of the board's picture.
    const { screen, root } = mount();
    const note = root.querySelector('.dia__note') as HTMLElement;

    for (const pin of ['5V', 'GND', 'A0', 'D0']) {
      expect(note.textContent, pin).toContain(pin);
    }
    screen.dispose();
  });

  it('stops a running trial when the input changes, because there is one device', () => {
    // Read from the source: a trial cannot be opened in jsdom, and what has to
    // hold is that the handler lets the old input go before writing the new
    // one. A microphone left held by ears nobody is watching costs the next
    // mode its recogniser, with this switch to blame and nothing saying so.
    const source = readFileSync(join(process.cwd(), 'src/ui/screens/MenuScreen.ts'), 'utf8');
    const click = source.slice(source.indexOf('const onClick = (): void => {\n        // One'));

    expect(click.indexOf('this.bench?.stop();')).toBeGreaterThan(-1);
    expect(click.indexOf('this.bench?.stop();')).toBeLessThan(click.indexOf('writeRoomSenseSource'));
  });

  it('keeps it in the device report, not above the modes', () => {
    // It is for an adult who has a board, so it belongs where the rest of what
    // this particular machine can and cannot do already is.
    const { screen, root } = mount();
    const report = root.querySelector('.settings__body') as HTMLElement;

    expect(report).not.toBeNull();
    expect(report.querySelector('.asr__choices--three')).not.toBeNull();
    screen.dispose();
  });
});
