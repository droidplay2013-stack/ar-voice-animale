import type { GameContext } from '@/app/GameContext';
import { DEFAULT_SENSITIVITY, readSensitivity, writeSensitivity } from '@/audio/sensitivity';
import { readCameraDim, writeCameraDim } from '@/fx/cameraDimPreference';
import { el } from './Screen';

export interface RoomControls {
  readonly element: HTMLElement;
  /** Lets go of the room meter. Called when the screen goes. */
  dispose(): void;
}

export interface RoomControlsOptions {
  /**
   * Whether this mode listens to the room at all.
   *
   * The party follows the music file and never opens the microphone, so a
   * sensitivity slider there would be a control that does nothing — which is
   * worse than an absent one, because an adult who moves it and sees no change
   * concludes the whole panel is broken.
   */
  readonly microphone?: boolean;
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
 * **One button each, not one for both.** They used to share a single ⚙, which
 * is a button that says nothing about what is behind it: an adult who wants the
 * room darker has to open a panel to find out whether darkening is in it. A
 * microphone and a lamp say what they are, and each opens only its own dial —
 * so the thing the adult came for is one press away and the one they did not
 * come for is not on the screen at all.
 *
 * **Still folded away.** This is a page a child is holding, and a strip of
 * sliders across it is four things to poke that are not the game.
 */
/** What these dials call themselves on `ui:tool-opened`. */
const DIALS = 'dials';

export function createRoomControls(
  context: GameContext,
  options: RoomControlsOptions = {},
): RoomControls {
  const listens = options.microphone !== false;

  /**
   * A labelled button and the one dial behind it.
   *
   * Each knows how to close the other, because two trays open at once over a
   * seven-centimetre genie is the clutter the fold exists to prevent.
   */
  const closers: Array<() => void> = [];
  const foldAway = (
    icon: string,
    label: string,
    modifier: string,
    rows: readonly HTMLElement[],
  ): readonly [HTMLElement, HTMLElement] => {
    const button = el('button', {
      className: `dials__open dials__open--${modifier}`,
      text: icon,
      attrs: { type: 'button', 'aria-label': label, 'aria-expanded': 'false' },
    });
    const tray = el('div', { className: 'dials__tray', attrs: { hidden: 'hidden' } }, [...rows]);
    const close = (): void => {
      tray.setAttribute('hidden', 'hidden');
      button.setAttribute('aria-expanded', 'false');
      button.classList.remove('dials__open--on');
    };
    closers.push(close);
    button.addEventListener('click', () => {
      const shown = !tray.hasAttribute('hidden');
      for (const other of closers) other();
      if (shown) {
        // Folded by its own button. The sizing panel's header has been out of
        // sight while this was open, not merely closed, so it has to be told.
        context.bus.emit('ui:tool-closed', { tool: DIALS });
        return;
      }
      tray.removeAttribute('hidden');
      button.setAttribute('aria-expanded', 'true');
      button.classList.add('dials__open--on');
      // Said out loud, so the sizing panel — which hangs from this same corner
      // and is as wide as the screen has left — gets out of the way.
      context.bus.emit('ui:tool-opened', { tool: DIALS });
    });
    return [el('div', { className: 'dials__dial' }, [button, tray]), tray] as const;
  };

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
      'aria-label': 'حساسية المؤثرات',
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
  let lastHeard = sensitivity > 0 ? sensitivity : DEFAULT_SENSITIVITY;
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

  // **A meter beside the slider, not only in the footer.**
  //
  // A gate cannot be set without seeing what it is being set against: an adult
  // told to turn the sensitivity down until the room stops being heard needs
  // to see the room being heard. The quiz's own meter is at the bottom of the
  // screen and only while a question is not standing, which is exactly when
  // this panel is open — so it is no use for this, and «اين ذهب مؤشر المايك»
  // was asked about precisely that absence.
  //
  // It shows the level **after** the gate, which is the whole point: drag the
  // slider down and watch the fan stop registering.
  const heard = el('span', { className: 'dials__heard' });
  const roomMeter = el('span', { className: 'dials__level' }, [heard]);
  const stopWatching = listens
    ? context.bus.on('audio:room', ({ level, blow }) => {
        heard.style.width = `${Math.round(Math.min(1, Math.max(level, blow)) * 100)}%`;
      })
    : undefined;

  const dials: HTMLElement[] = [];
  if (listens) {
    const [earDial] = foldAway('🎤 الحساسية', 'حساسية المؤثرات', 'ear', [
      el('span', { className: 'dials__title', text: 'حساسية التصفيق والنفخ والصفير' }),
      el('label', { className: 'dials__row' }, [
        el('span', { className: 'dials__icon', text: '🎤' }),
        ear,
        mute,
      ]),
      el('span', { className: 'dials__ends' }, [
        el('span', { text: 'أقل: مكان فيه ضوضاء' }),
        el('span', { text: 'أكثر: طفل هادئ' }),
      ]),
      roomMeter,
    ]);
    dials.push(earDial);
  }
  const [lampDial] = foldAway('🔆', 'إضاءة خلفية الكاميرا', 'lamp', [
    el('label', { className: 'dials__row' }, [
      el('span', { className: 'dials__icon', text: '🔆' }),
      lamp,
    ]),
  ]);
  dials.push(lampDial);

  paintMute();

  // And the other way round: the sizing panel opening folds these away.
  const standDown = context.bus.on('ui:tool-opened', ({ tool }) => {
    if (tool === DIALS) return;
    for (const close of closers) close();
  });

  return {
    element: el('div', { className: 'dials' }, dials),
    dispose: () => {
      standDown.dispose();
      stopWatching?.dispose();
    },
  };
}
