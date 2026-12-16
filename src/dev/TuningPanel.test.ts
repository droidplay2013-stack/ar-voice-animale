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
