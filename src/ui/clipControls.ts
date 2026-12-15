import type { GameContext } from '@/app/GameContext';
import { el } from './Screen';

/** Arabic labels for the logical clip names, so the controls read naturally. */
export const CLIP_LABELS: Readonly<Record<string, string>> = {
  idle: 'وقوف',
  walk: 'مشي',
  run: 'ركض',
  sit: 'جلوس',
  stand: 'قيام',
  jump: 'قفز',
  bark: 'نباح',
  dance: 'رقص',
  eat: 'أكل',
  'roll-over': 'تدحرج',
  'shake-paw': 'صافحني',
};

/**
 * One button that asks for one animation. Shared by the preview HUD and the AR
 * HUD so the two never drift apart — and replaced wholesale by the voice
 * commands in phase 9, at which point deleting it is a single import.
 *
 * The caller owns the cleanup; it passes the remover to its own store.
 */
export function createClipButton(
  context: GameContext,
  clip: string,
  onDispose: (fn: () => void) => void,
): HTMLElement {
  const button = el('button', {
    className: 'hud__clip',
    text: CLIP_LABELS[clip] ?? clip,
    attrs: { type: 'button' },
  });
  const onClick = (): void => context.bus.emit('ui:clip-requested', { clip });
  button.addEventListener('click', onClick);
  onDispose(() => button.removeEventListener('click', onClick));
  return button;
}
