import type { GameContext } from '@/app/GameContext';
import { getMission } from '@/config/missions';
import type { DisposableStore } from '@/core/Disposable';
import { el } from './Screen';

/**
 * The mission under way: its name, a dot per order, and the stars at the end.
 *
 * Shared by both of the dog's screens, and invisible in ordinary play — it
 * appears at the first `mission:started`, which only the missions mode sends.
 */
export function createMissionBar(context: GameContext, resources: DisposableStore): HTMLElement {
  const title = el('span', { className: 'mission__title' });
  const dots = el('span', { className: 'mission__dots', attrs: { 'aria-hidden': 'true' } });
  const bar = el('p', { className: 'mission', attrs: { role: 'status' } }, [title, dots]);
  bar.hidden = true;

  const show = (missionId: string, completed: number): void => {
    const mission = getMission(missionId);
    if (!mission) return;
    title.textContent = mission.title;
    dots.replaceChildren(
      ...mission.steps.map((_, index) =>
        el('span', {
          className: index < completed ? 'mission__dot mission__dot--done' : 'mission__dot',
        }),
      ),
    );
    bar.setAttribute('aria-label', `${mission.title}: ${completed} من ${mission.steps.length}`);
    bar.hidden = false;
  };

  resources.add(context.bus.on('mission:started', ({ missionId }) => show(missionId, 0)));
  resources.add(
    context.bus.on('mission:progress', ({ missionId, completed }) => show(missionId, completed)),
  );
  resources.add(
    context.bus.on('mission:completed', ({ stars }) => {
      dots.replaceChildren(el('span', { className: 'mission__stars', text: '⭐'.repeat(stars) }));
    }),
  );
  return bar;
}
