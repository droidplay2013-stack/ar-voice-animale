import { describe, expect, it, vi } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { createArCoach } from './arCoach';

/**
 * The one instruction shown while the scene is being put down.
 *
 * Every test here is a fault that was on a real phone. The component replaced
 * three hand-rolled copies of a hint that said nothing for the first ten
 * seconds and could reappear over a lesson already under way, and it is the
 * latch — gone stays gone — that the request was actually about.
 */
function open(surface: 'table' | 'floor' = 'table') {
  const bus = new EventBus<GameEvents>();
  const coach = createArCoach({ bus } as unknown as GameContext, surface);
  return { bus, coach, element: coach.element };
}

const words = (element: HTMLElement): string =>
  element.querySelector('.coach__text')?.textContent ?? '';

describe('the AR instruction', () => {
  it('speaks from the first second, without waiting for a surface', () => {
    const { element } = open();

    // The fault it exists for: the old hint was hidden until `ar:surface-found`,
    // so a child aiming a phone at a blank wall — exactly when they most need
    // telling to move it — saw nothing at all.
    expect(element.classList.contains('coach--visible')).toBe(true);
    expect(words(element)).toBe('حرّك الكاميرا ببطء فوق طاولة أو أيّ سطح مستوٍ');
  });

  it('names the surface the mode actually uses', () => {
    expect(words(open('floor').element)).toBe('حرّك الكاميرا ببطء نحو الأرض');
  });

  it('changes what it says, and stops the dots, once a surface is found', () => {
    const { bus, element } = open();

    bus.emit('ar:surface-found', {});

    expect(words(element)).toBe('انقر على السطح لتبدأ');
    // The state is carried in a class as well as in the words, because the
    // dots stopping is the part a child who cannot read can see.
    expect(element.classList.contains('coach--ready')).toBe(true);
    expect(element.classList.contains('coach--searching')).toBe(false);
  });

  it('goes back to searching when the surface is lost', () => {
    const { bus, element } = open();

    bus.emit('ar:surface-found', {});
    bus.emit('ar:surface-lost', {});

    expect(words(element)).toBe('حرّك الكاميرا ببطء فوق طاولة أو أيّ سطح مستوٍ');
    expect(element.classList.contains('coach--searching')).toBe(true);
  });

  it('leaves when the scene is placed', () => {
    const { bus, element } = open();

    bus.emit('ar:animal-placed', { animalId: 'dog' });

    expect(element.classList.contains('coach--visible')).toBe(false);
  });

  it('leaves when the guide starts talking, even if nothing was ever placed', () => {
    const { bus, element } = open();

    // The patience path reveals the scene after twelve seconds without ever
    // finding a surface. Whatever route the lesson arrived by, an instruction
    // about aiming the camera is wrong once the genie is speaking.
    bus.emit('guide:line', { text: 'انظر! هذا كلبي', expression: 'happy' });

    expect(element.classList.contains('coach--visible')).toBe(false);
  });

  it('never comes back once it has gone', () => {
    const { bus, element } = open();

    bus.emit('ar:animal-placed', { animalId: 'dog' });
    // Hit testing keeps running after placement, so this arrives routinely —
    // and used to put setting-up instructions back over a question in progress.
    bus.emit('ar:surface-found', {});

    expect(element.classList.contains('coach--visible')).toBe(false);
    // Not merely still hidden: nothing changed behind the fade either, so no
    // new wording can flash during the third of a second before it is removed.
    expect(element.classList.contains('coach--ready')).toBe(false);
    expect(words(element)).toBe('حرّك الكاميرا ببطء فوق طاولة أو أيّ سطح مستوٍ');

    // And the other way round: lost after placement must not restart it.
    bus.emit('ar:surface-lost', {});
    expect(element.classList.contains('coach--visible')).toBe(false);
  });

  it('is taken out of the layout, so it cannot swallow a tap meant for the scene', () => {
    vi.useFakeTimers();
    try {
      const { bus, element } = open();
      const host = document.createElement('div');
      host.appendChild(element);

      bus.emit('ar:animal-placed', { animalId: 'dog' });
      expect(host.contains(element)).toBe(true); // still fading

      vi.advanceTimersByTime(400);
      expect(host.contains(element)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops listening when the screen does', () => {
    const { bus, coach, element } = open();

    coach.dispose();
    bus.emit('ar:surface-found', {});

    expect(words(element)).toBe('حرّك الكاميرا ببطء فوق طاولة أو أيّ سطح مستوٍ');
  });
});
