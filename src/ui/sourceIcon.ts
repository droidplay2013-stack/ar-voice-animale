import type { RoomSenseSource } from '@/audio/roomSensePreference';

/**
 * A small drawing beside each sound source, so the row says what it is before
 * it is read.
 *
 * **Drawn rather than photographed, and deliberately not the Arduino logo.**
 * The infinity mark is a trademark, and a photograph of a board is somebody's
 * photograph; a board drawn from its own outline — the rectangle, the two pin
 * headers, the USB socket on the left edge — is recognisable to anyone who has
 * held one and belongs to nobody. Asked for as «ضع صورة أو رمز للأردوينو».
 *
 * The simulated board is the same drawing with a broken line, which is the
 * whole truth about it in one stroke: that shape, with nothing there.
 */

/** The board, as an outline. `dash` empty draws it solid. */
function board(dash: string): string {
  return `
    <rect x="3" y="7" width="26" height="18" rx="2.5"
          fill="none" stroke="currentColor" stroke-width="1.6" ${dash} />
    <rect x="1" y="11" width="4" height="7" rx="1" fill="currentColor" />
    <g fill="currentColor">
      <rect x="7" y="8.5" width="18" height="2.2" rx="1.1" opacity="0.85" />
      <rect x="7" y="21.3" width="18" height="2.2" rx="1.1" opacity="0.85" />
    </g>
    <circle cx="12" cy="16" r="2" fill="none" stroke="currentColor" stroke-width="1.4" />
    <rect x="17" y="14" width="7" height="4" rx="1" fill="currentColor" opacity="0.55" />
  `;
}

/** The phone's own microphone: a capsule on a stand. */
function microphone(): string {
  return `
    <rect x="12" y="4" width="8" height="13" rx="4"
          fill="none" stroke="currentColor" stroke-width="1.7" />
    <path d="M8 15a8 8 0 0 0 16 0" fill="none" stroke="currentColor"
          stroke-width="1.7" stroke-linecap="round" />
    <path d="M16 23v5M12 28h8" fill="none" stroke="currentColor"
          stroke-width="1.7" stroke-linecap="round" />
  `;
}

const DRAWINGS: Readonly<Record<RoomSenseSource, string>> = Object.freeze({
  phone: microphone(),
  board: board(''),
  simulated: board('stroke-dasharray="3.5 2.5"'),
});

/**
 * The drawing for one source, ready to put in its row.
 *
 * Hidden from screen readers: the row already says the same thing in words,
 * and a reader that announced «صورة» before them would make the choice longer
 * to hear, not clearer.
 */
export function createSourceIcon(source: RoomSenseSource): HTMLElement {
  const holder = document.createElement('span');
  holder.className = 'asr__icon';
  holder.setAttribute('aria-hidden', 'true');
  holder.innerHTML = `<svg viewBox="0 0 32 32" width="32" height="32">${DRAWINGS[source]}</svg>`;
  return holder;
}
