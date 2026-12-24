import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { DisposableStore } from '@/core/Disposable';
import type { GameContext } from '@/app/GameContext';
import type { GameEvents } from '@/core/events/GameEvents';
import { createNoiseLegend } from './noiseLegend';

/**
 * What the dog's screen says about the four noises.
 *
 * The tricks themselves are tested in `noisesAreTricks`. This is about whether
 * a child can find out they exist: before it, a whistle, a clap, two claps and
 * a breath all did something and nothing on the screen mentioned any of them.
 */
function mount(): { legend: HTMLElement; bus: EventBus<GameEvents>; resources: DisposableStore } {
  const bus = new EventBus<GameEvents>();
  const resources = new DisposableStore();
  const legend = createNoiseLegend({ bus } as unknown as GameContext, resources);
  return { legend, bus, resources };
}

const shown = (legend: HTMLElement): boolean => legend.classList.contains('noises--visible');

describe('the noises the dog answers, on screen', () => {
  it('names every noise, and what each one does', () => {
    const { legend, resources } = mount();
    const text = legend.textContent ?? '';

    for (const noise of ['صفير', 'تصفيقة', 'فرقعة مزدوجة', 'نفخة']) {
      expect(text, `«${noise}» is missing`).toContain(noise);
    }
    // And the consequence, which is the half that makes it worth reading.
    for (const does of ['يأتي', 'ينام', 'يتدحرج']) {
      expect(text, `«${does}» is missing`).toContain(does);
    }
    resources.dispose();
  });

  it('says the two strikes do the same thing, on one row', () => {
    // A clap and the tongue now both lay the dog down, and the half-second wait
    // that used to tell one clap from two is gone. Two rows with the same
    // consequence would read as two different tricks and send a child looking
    // for the difference between them.
    const { legend, resources } = mount();
    const rows = [...legend.querySelectorAll('.noises__row')].map((row) => row.textContent ?? '');

    const sleepers = rows.filter((row) => row.includes('ينام'));
    expect(sleepers).toHaveLength(1);
    expect(sleepers[0]).toContain('تصفيقة');
    expect(sleepers[0]).toContain('فرقعة');
    resources.dispose();
  });

  it('stays out of the way while the child is being asked about a letter', () => {
    // During the opening show the dog is still inside the dust and the question
    // on the table is the name of a letter. A row of tricks beside it is an
    // invitation to stop listening to it.
    const { legend, bus, resources } = mount();

    expect(shown(legend)).toBe(false);
    bus.emit('guide:intro-started', { letter: 'ك', word: 'كلب' });
    expect(shown(legend)).toBe(false);
    resources.dispose();
  });

  it('appears once the dog is actually there', () => {
    const { legend, bus, resources } = mount();

    bus.emit('guide:intro-started', { letter: 'ك', word: 'كلب' });
    bus.emit('guide:intro-finished', {});

    expect(shown(legend)).toBe(true);
    resources.dispose();
  });

  it('appears anyway for a dog that arrived without a show', () => {
    // A second animal, or a show that failed somewhere between the dust and
    // the hand-over. The dog still answers all four noises, and a legend that
    // waits for a beat that never fires is a legend nobody ever sees.
    const { legend, bus, resources } = mount();

    bus.emit('command:heard', { action: 'sit', feedback: 'حسنًا' });

    expect(shown(legend)).toBe(true);
    resources.dispose();
  });
});
