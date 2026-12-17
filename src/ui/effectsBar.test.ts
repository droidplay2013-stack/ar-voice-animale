import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEffectsBar } from './effectsBar';
import { EventBus } from '@/core/EventBus';
import { DisposableStore } from '@/core/Disposable';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { Ticker } from '@/core/Ticker';
import { gameConfig } from '@/config/gameConfig';
import type { GameContext, GameEventBus } from '@/app/GameContext';
import type { GameEvents } from '@/core/events/GameEvents';

function build(): {
  bar: HTMLElement;
  bus: GameEventBus;
  levels: number[];
  beats: number[];
  breaths: number[];
  whistles: number[];
  resources: DisposableStore;
} {
  const bus = new EventBus<GameEvents>();
  const context: GameContext = {
    bus,
    logger: Logger.create(LogLevel.Silent, new MemorySink()),
    ticker: new Ticker(),
    config: gameConfig,
    capabilities: {
      webgl: true,
      webxr: false,
      immersiveAR: false,
      speechRecognition: false,
      webAudio: true,
      secureContext: true,
      touch: true,
    },
  };

  const levels: number[] = [];
  const beats: number[] = [];
  const breaths: number[] = [];
  const whistles: number[] = [];
  const resources = new DisposableStore();
  resources.add(bus.on('audio:level', ({ volume }) => levels.push(volume)));
  resources.add(bus.on('audio:beat', ({ intensity }) => beats.push(intensity)));
  resources.add(bus.on('audio:blow', ({ strength }) => breaths.push(strength)));
  resources.add(bus.on('audio:whistle', ({ strength }) => whistles.push(strength)));

  return {
    bar: createEffectsBar(context, resources),
    bus,
    levels,
    beats,
    breaths,
    whistles,
    resources,
  };
}

/** jsdom has no pointer capture; the real one is a no-op here either way. */
function press(button: Element, type: string): void {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  button.dispatchEvent(event);
}

describe('the shout button', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is loud the instant it is pressed', () => {
    const { bar, levels, resources } = build();
    const shout = bar.querySelector('.effect--shout')!;

    press(shout, 'pointerdown');

    // The whole reported fault. It used to start at zero and climb by six
    // hundredths every fiftieth of a second, so a tap — which is what a button
    // invites — asked the letter to grow by about a seventh and then let it
    // fall straight back. That is invisible, and the effect was reported as
    // simply not working.
    expect(levels[0]).toBeGreaterThan(0.4);
    resources.dispose();
  });

  it('keeps getting louder while it is held', () => {
    const { bar, levels, resources } = build();
    const shout = bar.querySelector('.effect--shout')!;

    press(shout, 'pointerdown');
    const onset = levels[0]!;
    vi.advanceTimersByTime(600);

    // A dial the child is turning, not a switch. Holding has to be worth more
    // than tapping or the hold is a lie.
    expect(levels.at(-1)!).toBeGreaterThan(onset);
    expect(levels.at(-1)!).toBeLessThanOrEqual(1);
    resources.dispose();
  });

  it('never asks for more than a full shout', () => {
    const { bar, levels, resources } = build();
    const shout = bar.querySelector('.effect--shout')!;

    press(shout, 'pointerdown');
    vi.advanceTimersByTime(10_000);

    // Held by a determined five-year-old for ten seconds.
    expect(Math.max(...levels)).toBe(1);
    resources.dispose();
  });

  it('settles when the press ends', () => {
    const { bar, levels, resources } = build();
    const shout = bar.querySelector('.effect--shout')!;

    press(shout, 'pointerdown');
    vi.advanceTimersByTime(300);
    press(shout, 'pointerup');

    expect(levels.at(-1)).toBe(0);
    resources.dispose();
  });

  it('survives a finger that drifts off the button', () => {
    const { bar, levels, resources } = build();
    const shout = bar.querySelector('.effect--shout')!;

    press(shout, 'pointerdown');
    press(shout, 'pointerleave');
    vi.advanceTimersByTime(300);

    // `pointerleave` used to end the shout. On a phone a child's finger drifts
    // a few pixels during almost every press, so the letter twitched and
    // dropped back — the effect looked broken rather than merely missed.
    expect(levels.at(-1)).toBeGreaterThan(0);
    resources.dispose();
  });

  it('still lets go when the browser takes the press away', () => {
    const { bar, levels, resources } = build();
    const shout = bar.querySelector('.effect--shout')!;

    press(shout, 'pointerdown');
    vi.advanceTimersByTime(300);
    press(shout, 'pointercancel');
    const settled = levels.at(-1);
    vi.advanceTimersByTime(1000);

    // A scroll or a back gesture never sends a `pointerup`. Without this the
    // letter would stay swollen for the rest of the round.
    expect(settled).toBe(0);
    expect(levels.at(-1)).toBe(0);
    resources.dispose();
  });

  it('leaves no timer running once disposed', () => {
    const { bar, resources } = build();
    const shout = bar.querySelector('.effect--shout')!;

    press(shout, 'pointerdown');
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    resources.dispose();

    // The timer itself, not what it emits. Disposing the store also unhooks the
    // listener, so watching the events would pass with the timer still running
    // for the life of the page — the leak this is meant to catch.
    expect(vi.getTimerCount()).toBe(0);
  });
});

/**
 * **The held buttons are dials, not switches.**
 *
 * The microphone reports a shout, a whistle and a breath as a *level* — how
 * loud, how hard, continuously. Two of the three used to emit a flat 1 the
 * instant they went down, so pressing them could not mean the same thing as
 * doing them, which is the gap «اجعلها تفعل عمل المؤثر الصوتي» names.
 */
describe.each([
  ['the blow button', '.effect--blow', 'breaths'] as const,
  ['the whistle button', '.effect--whistle', 'whistles'] as const,
])('%s asks for a level, not a switch', (_name, selector, channel) => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts strong and keeps climbing while it is held', () => {
    const built = build();
    const sent = built[channel];
    const button = built.bar.querySelector(selector) as HTMLElement;

    press(button, 'pointerdown');
    // Strong from the first instant: a press that started at nothing moved the
    // letter by a seventh and let it fall straight back, which is how the
    // shout earned this and why it is now shared.
    expect(sent[0]).toBeGreaterThan(0.3);
    const onset = sent[0] as number;
    // And short of full, or holding it has nowhere left to go.
    expect(onset).toBeLessThan(1);

    vi.advanceTimersByTime(300);
    expect(sent.at(-1) as number).toBeGreaterThan(onset);

    // Never past a full breath, however long a child leans on it.
    vi.advanceTimersByTime(5000);
    expect(Math.max(...sent)).toBe(1);

    press(button, 'pointerup');
    expect(sent.at(-1)).toBe(0);
    built.resources.dispose();
  });

  it('lets go on the way out, and leaves no timer behind', () => {
    const built = build();
    const sent = built[channel];
    press(built.bar.querySelector(selector) as HTMLElement, 'pointerdown');
    vi.advanceTimersByTime(200);

    built.resources.dispose();

    // Or the letter stays leaning — or hanging in the air — over whatever
    // screen comes next, with a timer still running for the life of the page.
    expect(sent.at(-1)).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the clap button', () => {
  it('is a full clap on a single tap', () => {
    const { bar, beats, resources } = build();

    (bar.querySelector('.effect--clap') as HTMLElement).click();

    // A clap is an instant, not a dial: there is no half a clap to ask for.
    expect(beats).toEqual([1]);
    resources.dispose();
  });
});
