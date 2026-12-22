import { el } from './Screen';

/**
 * A serial monitor, on the glass.
 *
 * **What it is for, in one sentence.** Both sources of effects end in the same
 * four booleans, so a board and an FFT are indistinguishable from the outside
 * — and the project's central claim, that the *board* understands the effects
 * while the microphone only converts, would have to be taken on trust. This
 * panel is that claim made checkable: it shows the board's own protocol,
 * `R <level> <zcr> <peak>`, arriving.
 *
 * **Its absence says as much as its presence.** There is no board behind
 * `MicLevel`, so no monitor is emitted and no panel appears. Switch the source
 * to the phone and the panel goes; switch it back and the lines return. That
 * pairing is the demonstration, and it is why this reads an optional member
 * rather than a flag somebody could set by hand.
 *
 * Latin and left-to-right inside, because the protocol is: a serial line read
 * right-to-left is not the line the board sent.
 */
export interface BoardMonitorView {
  readonly element: HTMLElement;
  /** Shows a board's latest lines. */
  show(label: string, lines: readonly string[], count: number): void;
  /** Hides the panel: no board, nothing to show. */
  clear(): void;
}

export function createBoardMonitor(): BoardMonitorView {
  const title = el('span', { className: 'board__name' });
  const counter = el('span', { className: 'board__count' });
  const stream = el('pre', { className: 'board__stream', attrs: { dir: 'ltr' } });

  const element = el(
    'aside',
    {
      className: 'board',
      // A readout, not a control. Announced politely or a screen reader would
      // read fifty lines a second over everything else.
      attrs: { 'aria-live': 'off', hidden: 'hidden' },
    },
    [el('header', { className: 'board__head' }, [title, counter]), stream],
  );

  return {
    element,

    show(label, lines, count) {
      element.removeAttribute('hidden');
      title.textContent = label;
      // The count is what proves it is live rather than a picture of a
      // monitor: it climbs whether or not the numbers happen to change.
      counter.textContent = `${count}`;
      stream.textContent = lines.join('\n');
    },

    clear() {
      element.setAttribute('hidden', 'hidden');
      stream.textContent = '';
      title.textContent = '';
      counter.textContent = '';
    },
  };
}
