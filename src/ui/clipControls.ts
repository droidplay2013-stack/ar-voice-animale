import type { GameContext } from '@/app/GameContext';
import { el } from './Screen';

/** Arabic labels for the logical clip names, so the controls read naturally. */
export const CLIP_LABELS: Readonly<Record<string, string>> = {
  idle: 'وقوف',
  walk: 'مشي',
  run: 'ركض',
  sit: 'جلوس',
  'lie-down': 'نوم',
  stand: 'قيام',
  jump: 'قفز',
  bark: 'نباح',
  dance: 'رقص',
  'roll-over': 'تدحرج',
  'shake-paw': 'صافحني',
};

/**
 * The generated moves worth a button, and what to call them.
 *
 * Not every command: «قف» and «اتبعني» make no sense as a tap, and a wall of
 * fourteen buttons is no use to a five-year-old. These are the three the dog
 * does that a child wants to see again, and they are the ones with no
 * animation behind them — so without this they had no button at all.
 */
export const COMMAND_BUTTONS: readonly { readonly action: string; readonly label: string }[] = [
  { action: 'COME', label: 'تعال' },
  { action: 'JUMP', label: 'قفز' },
  { action: 'DANCE', label: 'رقص' },
];

/** One button that asks for one generated move. */
export function createCommandButton(
  context: GameContext,
  entry: { readonly action: string; readonly label: string },
  onDispose: (fn: () => void) => void,
  rank: 'primary' | 'extra' = 'primary',
): HTMLElement {
  const button = el('button', {
    className: rank === 'extra' ? 'hud__clip hud__clip--extra' : 'hud__clip',
    text: entry.label,
    attrs: { type: 'button' },
  });
  const onClick = (): void =>
    context.bus.emit('ui:command-requested', { action: entry.action });
  button.addEventListener('click', onClick);
  onDispose(() => button.removeEventListener('click', onClick));
  return button;
}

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
  rank: 'primary' | 'extra' = 'primary',
): HTMLElement {
  const button = el('button', {
    className: rank === 'extra' ? 'hud__clip hud__clip--extra' : 'hud__clip',
    text: CLIP_LABELS[clip] ?? clip,
    attrs: { type: 'button' },
  });
  const onClick = (): void => context.bus.emit('ui:clip-requested', { clip });
  button.addEventListener('click', onClick);
  onDispose(() => button.removeEventListener('click', onClick));
  return button;
}
