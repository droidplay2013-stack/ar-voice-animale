import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { readSensitivity, writeSensitivity } from '@/audio/sensitivity';
import { readCameraDim, writeCameraDim } from '@/fx/cameraDimPreference';
import { createRoomControls } from './roomControls';

/**
 * The two dials in the AR header.
 *
 * They exist because both questions they answer can only be asked while the
 * round is running: whether the room is too noisy is discovered when the letter
 * sits inflated with nobody speaking, and whether it is too bright is
 * discovered when the dust is invisible against a sunlit table.
 *
 * What these tests hold is that the panel never lies about the state it is
 * showing — a slider that opens at a default while the game is running at some
 * other value is worse than no slider, because the adult then moves it and the
 * first thing they do is change a setting they meant to leave alone.
 */
function build(): {
  element: HTMLElement;
  bus: EventBus<GameEvents>;
  heard: number[];
  dimmed: number[];
} {
  const bus = new EventBus<GameEvents>();
  const heard: number[] = [];
  const dimmed: number[] = [];
  bus.on('audio:sensitivity', ({ value }) => heard.push(value));
  bus.on('ar:dim', ({ value }) => dimmed.push(value));
  const { element } = createRoomControls({ bus } as unknown as GameContext);
  return { element, bus, heard, dimmed };
}

const sliders = (element: HTMLElement): HTMLInputElement[] =>
  [...element.querySelectorAll<HTMLInputElement>('.dials__slider')];
const mute = (element: HTMLElement): HTMLButtonElement =>
  element.querySelector('.dials__mute') as HTMLButtonElement;
const opener = (element: HTMLElement): HTMLButtonElement =>
  element.querySelector('.dials__open') as HTMLButtonElement;
const tray = (element: HTMLElement): HTMLElement =>
  element.querySelector('.dials__tray') as HTMLElement;

const drag = (slider: HTMLInputElement, value: number): void => {
  slider.value = String(value);
  slider.dispatchEvent(new Event('input'));
};

describe('the dials in the AR header', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('stays folded away until it is asked for', () => {
    // A child is holding this screen. A strip of sliders across it is four
    // things to poke that are not the game.
    const { element } = build();

    expect(tray(element).hasAttribute('hidden')).toBe(true);
    expect(opener(element).getAttribute('aria-expanded')).toBe('false');

    opener(element).click();

    expect(tray(element).hasAttribute('hidden')).toBe(false);
    expect(opener(element).getAttribute('aria-expanded')).toBe('true');
  });

  it('opens each slider where the game is actually running', () => {
    writeSensitivity(0.25);
    writeCameraDim(0.4);

    const { element } = build();
    const [ear, lamp] = sliders(element);

    expect(ear?.value).toBe('25');
    expect(lamp?.value).toBe('40');
  });

  it('keeps the sensitivity it was given, past the end of the round', () => {
    const { element, heard } = build();

    drag(sliders(element)[0]!, 30);

    expect(heard.at(-1)).toBeCloseTo(0.3, 5);
    // Written, not only announced: the next round reads the stored value, and
    // a room that was quietened once should not come back loud.
    expect(readSensitivity()).toBeCloseTo(0.3, 5);
  });

  it('mutes and comes back to where it was, not to a default', () => {
    // The undo matters more than the mute. An adult who silenced a noisy room
    // at 0.3 and then let it back in at 0.6 has had the game change under the
    // child twice, and only asked for it once.
    writeSensitivity(0.3);
    const { element, heard } = build();

    mute(element).click();
    expect(heard.at(-1)).toBe(0);
    expect(mute(element).getAttribute('aria-pressed')).toBe('true');

    mute(element).click();
    expect(heard.at(-1)).toBeCloseTo(0.3, 5);
    expect(mute(element).getAttribute('aria-pressed')).toBe('false');
  });

  it('treats a slider dragged to zero as a mute it can undo', () => {
    writeSensitivity(0.45);
    const { element, heard } = build();

    drag(sliders(element)[0]!, 0);
    expect(heard.at(-1)).toBe(0);
    expect(mute(element).getAttribute('aria-pressed')).toBe('true');

    mute(element).click();
    expect(heard.at(-1)).toBeCloseTo(0.45, 5);
  });

  it('shows the room beside the dial that is gating it', () => {
    // «اين ذهب مؤشر المايك». A gate cannot be set without seeing what it is
    // being set against, and the quiz's own meter is at the foot of the screen
    // and absent while a question stands — which is exactly when this panel is
    // open.
    const { element, bus } = build();
    const heard = element.querySelector('.dials__heard') as HTMLElement;

    expect(heard).not.toBeNull();

    bus.emit('audio:room', { level: 0.5, blow: 0 });
    expect(heard.style.width).toBe('50%');

    // Whichever of the two is louder: a child whistling at a flat bar concludes
    // the microphone is dead.
    bus.emit('audio:room', { level: 0.1, blow: 0.8 });
    expect(heard.style.width).toBe('80%');
  });

  it('stops watching the room when the screen goes', () => {
    // A mode is opened and closed many times in a session. A listener left
    // behind each time is a leak nothing on screen would ever show.
    const bus = new EventBus<GameEvents>();
    const dials = createRoomControls({ bus } as unknown as GameContext);
    const heard = dials.element.querySelector('.dials__heard') as HTMLElement;

    bus.emit('audio:room', { level: 0.5, blow: 0 });
    expect(heard.style.width).toBe('50%');

    dials.dispose();
    bus.emit('audio:room', { level: 0.9, blow: 0 });
    expect(heard.style.width).toBe('50%');
  });

  it('gives the microphone and the lamp a button each', () => {
    // A single ⚙ is a button that says nothing about what is behind it: an
    // adult who wants the room darker has to open a panel to find out whether
    // darkening is in it. A microphone and a lamp say what they are.
    const { element } = build();

    const buttons = [...element.querySelectorAll<HTMLButtonElement>('.dials__open')];
    expect(buttons).toHaveLength(2);
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([
      'شدّة الميكروفون وكتمه',
      'إضاءة خلفية الكاميرا',
    ]);
  });

  it('opens one dial at a time', () => {
    const { element } = build();
    const [earButton, lampButton] = [
      ...element.querySelectorAll<HTMLButtonElement>('.dials__open'),
    ];
    const trays = [...element.querySelectorAll<HTMLElement>('.dials__tray')];

    earButton!.click();
    expect(trays[0]!.hasAttribute('hidden')).toBe(false);
    expect(trays[1]!.hasAttribute('hidden')).toBe(true);

    lampButton!.click();
    // Two trays open at once over a seven-centimetre genie is the clutter the
    // fold exists to prevent.
    expect(trays[0]!.hasAttribute('hidden')).toBe(true);
    expect(trays[1]!.hasAttribute('hidden')).toBe(false);

    lampButton!.click();
    expect(trays[1]!.hasAttribute('hidden')).toBe(true);
  });

  it('leaves the party the lamp alone, since it never listens', () => {
    const bus = new EventBus<GameEvents>();
    const { element } = createRoomControls({ bus } as unknown as GameContext, {
      microphone: false,
    });

    // A sensitivity dial in a mode that follows a music file is a control that
    // does nothing, which is worse than an absent one: an adult who moves it
    // and sees no change concludes the whole panel is broken.
    const buttons = [...element.querySelectorAll<HTMLButtonElement>('.dials__open')];
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.getAttribute('aria-label')).toBe('إضاءة خلفية الكاميرا');
  });

  it('dims the room and remembers it', () => {
    const { element, dimmed } = build();

    drag(sliders(element)[1]!, 35);

    expect(dimmed.at(-1)).toBeCloseTo(0.35, 5);
    expect(readCameraDim()).toBeCloseTo(0.35, 5);
  });
});
