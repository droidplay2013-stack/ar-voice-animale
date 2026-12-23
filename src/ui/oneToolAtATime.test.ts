import { afterEach, describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { createRoomControls } from './roomControls';
import { mountTuningPanel } from '@/dev/TuningPanel';

/**
 * The two adult tools that hang over a running round, together.
 *
 * Separately each behaves; it is having both that an adult actually has, and
 * what they reported is what the two do to each other: «زر المايك والاضاءة
 * يتداخل مع مربع الاحجام». They are put in opposite corners now — that part is
 * in the stylesheet — and they also stand down for one another, because two
 * open sheets of controls on a four-inch screen crowd each other wherever they
 * are put.
 */
function build(): {
  bus: EventBus<GameEvents>;
  dials: HTMLElement;
  root: HTMLElement;
} {
  const bus = new EventBus<GameEvents>();
  const root = document.createElement('div');
  document.body.appendChild(root);
  const { element } = createRoomControls({ bus } as unknown as GameContext);
  root.appendChild(element);
  mountTuningPanel(bus, root);
  return { bus, dials: element, root };
}

const opener = (root: HTMLElement): HTMLButtonElement =>
  root.querySelector('.dials__open') as HTMLButtonElement;
const tray = (root: HTMLElement): HTMLElement =>
  root.querySelector('.dials__tray') as HTMLElement;
const header = (root: HTMLElement): HTMLButtonElement =>
  root.querySelector('.tuning__toggle') as HTMLButtonElement;
const panel = (root: HTMLElement): HTMLElement =>
  root.querySelector('.tuning') as HTMLElement;

describe('the two adult tools over a round', () => {
  afterEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
  });

  it('folds the dials away when the sizing panel is opened', () => {
    const { root } = build();
    opener(root).click();
    expect(tray(root).hasAttribute('hidden')).toBe(false);

    header(root).click();

    expect(panel(root).classList.contains('tuning--open')).toBe(true);
    expect(tray(root).hasAttribute('hidden')).toBe(true);
    expect(opener(root).getAttribute('aria-expanded')).toBe('false');
  });

  it('shuts the sizing panel when a dial is opened', () => {
    const { root } = build();
    header(root).click();
    expect(panel(root).classList.contains('tuning--open')).toBe(true);

    opener(root).click();

    expect(tray(root).hasAttribute('hidden')).toBe(false);
    expect(panel(root).classList.contains('tuning--open')).toBe(false);
    // The mark on the layer goes with it, or the coach stays hidden behind a
    // panel that is no longer there.
    expect(root.classList.contains('tuning-open')).toBe(false);
  });

  it('does not shut itself when it is the one being opened', () => {
    // The obvious way to write this closes every tool on every announcement,
    // including the announcer's own — so a panel opens and shuts in the same
    // tap and nothing happens at all.
    const { root } = build();

    header(root).click();
    expect(panel(root).classList.contains('tuning--open')).toBe(true);

    opener(root).click();
    opener(root).click();
    // Closing a dial by pressing it again announces nothing, so the panel's
    // own state is untouched either way: what matters is the first press.
    expect(tray(root).hasAttribute('hidden')).toBe(true);
  });

  it('takes the space back when the dial folds away again', () => {
    // **Closing was not enough, and that is why it was reported twice.** Folded,
    // the panel is still its header strip, and the strip sits exactly where a
    // tray comes down — so an adult reaching for «الأحجام» found a tray under
    // their finger. It leaves the space entirely while a tray holds it, which
    // only works if something gives the space back.
    const { root } = build();

    opener(root).click();
    expect(panel(root).classList.contains('tuning--yielded')).toBe(true);

    opener(root).click();
    expect(tray(root).hasAttribute('hidden')).toBe(true);
    expect(panel(root).classList.contains('tuning--yielded')).toBe(false);
  });

  it('does not vanish when it is the one being opened', () => {
    const { root } = build();

    header(root).click();

    expect(panel(root).classList.contains('tuning--open')).toBe(true);
    expect(panel(root).classList.contains('tuning--yielded')).toBe(false);
  });
});
