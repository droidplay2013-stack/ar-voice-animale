import type { GameContext } from '@/app/GameContext';
import { readSensitivity, writeSensitivity } from '@/audio/sensitivity';
import { readCameraDim, writeCameraDim } from '@/fx/cameraDimPreference';
import { el } from './Screen';

export interface RoomControls {
  readonly element: HTMLElement;
}

/**
 * The two dials an adult needs while the game is running, not before it.
 *
 * **Why they are in AR and not only in the settings.** Both answer questions
 * that cannot be asked anywhere else. Whether the room is too noisy is
 * discovered when the letter sits inflated with nobody speaking; whether the
 * room is too bright is discovered when the dust is invisible against a sunlit
 * table. A setting on the start page would mean leaving the round, guessing,
 * and coming back to look.
 *
 * **Folded away by default.** This is a page a child is holding: a strip of
 * sliders across it is four things to poke that are not the game. One small
 * button opens it, and the dust and the letter keep the rest of the screen.
 */
export function createRoomControls(context: GameContext): RoomControls {
  const open = el('button', {
    className: 'dials__open',
    text: '⚙',
    attrs: { type: 'button', 'aria-label': 'إعدادات الصوت والإضاءة', 'aria-expanded': 'false' },
  });

  const mute = el('button', {
    className: 'dials__mute',
    attrs: { type: 'button', 'aria-label': 'كتم الميكروفون' },
  });

  const ear = el('input', {
    className: 'dials__slider',
    attrs: {
      type: 'range',
      min: '0',
      max: '100',
      step: '5',
      'aria-label': 'حساسيّة الميكروفون',
    },
  }) as HTMLInputElement;

  const lamp = el('input', {
    className: 'dials__slider',
    attrs: {
      type: 'range',
      min: '0',
      max: '80',
      step: '5',
      'aria-label': 'إعتام الغرفة',
    },
  }) as HTMLInputElement;

  // Read once, here: these are the stored values, and the panel is built when
  // the mode opens rather than every frame.
  let sensitivity = readSensitivity();
  // What mute returns to. Muting by dragging to zero and muting by pressing the
  // button must both be undoable, and to the same place.
  let lastHeard = sensitivity > 0 ? sensitivity : 0.6;
  ear.value = String(Math.round(sensitivity * 100));
  lamp.value = String(Math.round(readCameraDim() * 100));

  const paintMute = (): void => {
    const off = sensitivity <= 0;
    mute.textContent = off ? '🔇' : '🎤';
    mute.classList.toggle('dials__mute--off', off);
    mute.setAttribute('aria-pressed', String(off));
  };

  const sendEar = (value: number): void => {
    sensitivity = Math.min(1, Math.max(0, value));
    if (sensitivity > 0) lastHeard = sensitivity;
    ear.value = String(Math.round(sensitivity * 100));
    paintMute();
    // Stored here, beside the dimmer, and not only announced: the dial the
    // adult turned is the one that should survive the end of the round.
    writeSensitivity(sensitivity);
    context.bus.emit('audio:sensitivity', { value: sensitivity });
  };

  ear.addEventListener('input', () => sendEar(Number(ear.value) / 100));
  mute.addEventListener('click', () => sendEar(sensitivity > 0 ? 0 : lastHeard));

  lamp.addEventListener('input', () => {
    const dim = Math.min(1, Math.max(0, Number(lamp.value) / 100));
    writeCameraDim(dim);
    context.bus.emit('ar:dim', { value: dim });
  });

  const tray = el('div', { className: 'dials__tray', attrs: { hidden: 'hidden' } }, [
    el('label', { className: 'dials__row' }, [
      el('span', { className: 'dials__icon', text: '🎤' }),
      ear,
      mute,
    ]),
    el('label', { className: 'dials__row' }, [
      el('span', { className: 'dials__icon', text: '🔆' }),
      lamp,
    ]),
  ]);

  open.addEventListener('click', () => {
    const shown = !tray.hasAttribute('hidden');
    if (shown) tray.setAttribute('hidden', 'hidden');
    else tray.removeAttribute('hidden');
    open.setAttribute('aria-expanded', String(!shown));
    open.classList.toggle('dials__open--on', !shown);
  });

  paintMute();

  return { element: el('div', { className: 'dials' }, [open, tray]) };
}
