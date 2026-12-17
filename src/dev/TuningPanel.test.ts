import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountTuningPanel } from './TuningPanel';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';

/** The slider for a named control, found by its label rather than its order. */
function sliderFor(root: HTMLElement, label: string): HTMLInputElement {
  const row = [...root.querySelectorAll('.tuning__row')].find((node) =>
    node.querySelector('.tuning__label')?.textContent?.includes(label),
  );
  const slider = row?.querySelector('input');
  if (!slider) throw new Error(`no slider labelled "${label}"`);
  return slider as HTMLInputElement;
}

function setup(): { bus: EventBus<GameEvents>; root: HTMLElement } {
  const root = document.createElement('div');
  document.body.appendChild(root);
  return { bus: new EventBus<GameEvents>(), root };
}

describe('TuningPanel', () => {
  afterEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
  });

  it('publishes once on mount, so a stored tuning reaches the world', () => {
    const { bus, root } = setup();
    const changed = vi.fn();
    bus.on('dev:tuning-changed', changed);

    mountTuningPanel(bus, root);

    // Without this the world keeps its defaults until a slider happens to be
    // touched, and a reload silently discards the tuning that was saved.
    // Every knob starts where the code's own value is, so an untouched panel
    // changes nothing.
    expect(changed).toHaveBeenCalledWith(
      expect.objectContaining({ guide: 1, particles: 1, letters: 1, animal: 1 }),
    );
  });

  it('publishes the new size when a slider moves', () => {
    const { bus, root } = setup();
    const changed = vi.fn();
    mountTuningPanel(bus, root);
    bus.on('dev:tuning-changed', changed);

    const slider = sliderFor(root, 'حجم الكلب');
    slider.value = '2.5';
    slider.dispatchEvent(new Event('input'));

    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ animal: 2.5 }));
  });

  it('calibrates where the genie stands, not only how big it is', () => {
    const { bus, root } = setup();
    const changed = vi.fn();
    mountTuningPanel(bus, root);
    bus.on('dev:tuning-changed', changed);

    sliderFor(root, 'ارتفاع المساعد').value = '1.6';
    sliderFor(root, 'ارتفاع المساعد').dispatchEvent(new Event('input'));

    // On a surface half a metre across, "slightly too high" and "slightly too
    // big" are the same complaint, and both have to be adjustable while looking.
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ guideHeight: 1.6 }));
  });

  it('remembers the tuning across a remount', () => {
    const first = setup();
    mountTuningPanel(first.bus, first.root);
    const slider = sliderFor(first.root, 'حجم الكلب');
    slider.value = '1.75';
    slider.dispatchEvent(new Event('input'));

    const second = setup();
    const changed = vi.fn();
    second.bus.on('dev:tuning-changed', changed);
    mountTuningPanel(second.bus, second.root);

    // Tuning is a long conversation with the screen; losing it on every reload
    // makes the panel useless for the judgement it exists to support.
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ animal: 1.75 }));
  });

  it('puts everything back to the configured sizes on reset', () => {
    const { bus, root } = setup();
    mountTuningPanel(bus, root);
    const slider = sliderFor(root, 'حجم الكلب');
    slider.value = '0.5';
    slider.dispatchEvent(new Event('input'));
    const changed = vi.fn();
    bus.on('dev:tuning-changed', changed);

    (root.querySelector('.tuning__reset') as HTMLButtonElement).click();

    expect(changed).toHaveBeenCalledWith(
      expect.objectContaining({ guide: 1, particles: 1, letters: 1, animal: 1 }),
    );
    expect(slider.value).toBe('1');
  });

  it('counts the rounds that ended hearing nothing, and keeps them out of the log', () => {
    const { bus, root } = setup();
    mountTuningPanel(bus, root);

    bus.emit('voice:partial', { transcript: 'اجلس', isFinal: true });
    for (let round = 0; round < 8; round++) bus.emit('voice:round', { code: 'no-speech' });

    // The count is the measurement: eight empty rounds while a child is
    // speaking says the engine never got the device, and eight while the room
    // is quiet says nothing at all is wrong.
    const rounds = root.querySelector('.tuning__rounds');
    expect(rounds?.textContent).toContain('8');
    expect(rounds?.textContent).toContain('no-speech');

    // And the one word the child did say is still readable, which it would not
    // be if each round took a line.
    expect(root.querySelector('.tuning__heard')?.textContent).toContain('اجلس');
  });

  it('leaves nothing behind on dispose', () => {
    const { bus, root } = setup();
    const panel = mountTuningPanel(bus, root);
    const changed = vi.fn();
    bus.on('dev:tuning-changed', changed);

    panel.dispose();

    expect(root.querySelector('.tuning')).toBeNull();
    expect(changed).not.toHaveBeenCalled();
  });

  it('survives a storage that refuses to answer', () => {
    const { bus, root } = setup();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });

    // Private browsing and quota errors must not take the panel — or the boot
    // that mounts it — down with them.
    expect(() => mountTuningPanel(bus, root)).not.toThrow();
    expect(root.querySelector('.tuning')).not.toBeNull();
  });
});

/**
 * **Opening it has to be undoable.**
 *
 * The panel grows downward from a capped height with its header pinned, so the
 * way out is always on screen — but only if the header looks like a way out. It
 * read the same in both states, which is how an open panel came to look
 * permanent.
 */
describe('the sizing panel can be shut again', () => {
  afterEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
  });

  const toggle = (root: HTMLElement): HTMLButtonElement =>
    root.querySelector('.tuning__toggle') as HTMLButtonElement;

  it('starts closed, and says so', () => {
    const { bus, root } = setup();
    mountTuningPanel(bus, root);

    expect(root.querySelector('.tuning')?.classList.contains('tuning--open')).toBe(false);
    expect(toggle(root).getAttribute('aria-expanded')).toBe('false');
  });

  it('offers a visible way out once it is open', () => {
    const { bus, root } = setup();
    mountTuningPanel(bus, root);

    toggle(root).click();

    expect(root.querySelector('.tuning')?.classList.contains('tuning--open')).toBe(true);
    expect(toggle(root).getAttribute('aria-expanded')).toBe('true');
    // The close mark, not the gear. Without it the only control that shuts the
    // panel is indistinguishable from a title.
    expect(toggle(root).textContent).toContain('✕');
  });

  it('shuts on the second press, and says that too', () => {
    const { bus, root } = setup();
    mountTuningPanel(bus, root);

    toggle(root).click();
    toggle(root).click();

    expect(root.querySelector('.tuning')?.classList.contains('tuning--open')).toBe(false);
    expect(toggle(root).getAttribute('aria-expanded')).toBe('false');
    expect(toggle(root).textContent).toContain('⚙');
  });
});

describe('the open panel does not share the screen with the setting-up card', () => {
  afterEach(() => {
    localStorage.clear();
    document.body.replaceChildren();
  });

  it('marks the layer while it is open, and unmarks it when shut', () => {
    const { bus, root } = setup();
    mountTuningPanel(bus, root);
    const toggle = root.querySelector('.tuning__toggle') as HTMLButtonElement;

    toggle.click();
    expect(root.classList.contains('tuning-open')).toBe(true);

    toggle.click();
    expect(root.classList.contains('tuning-open')).toBe(false);
  });

  it('leaves no mark behind when the panel goes away open', () => {
    const { bus, root } = setup();
    const panel = mountTuningPanel(bus, root);
    (root.querySelector('.tuning__toggle') as HTMLButtonElement).click();

    panel.dispose();

    // Otherwise the class outlives the panel and the card it suppresses never
    // comes back — on the dev build, invisibly.
    expect(root.classList.contains('tuning-open')).toBe(false);
  });
});
