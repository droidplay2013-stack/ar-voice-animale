import { describe, expect, it } from 'vitest';
import { createBoardDiagram } from './boardDiagram';
import { createBoardBench } from './boardBench';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import type { BoardMonitor, RoomSense } from '@/audio/RoomSense';

const logger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

const monitor = (lines: readonly string[], count = lines.length): BoardMonitor => ({
  label: 'أردوينو محاكى',
  lines,
  count,
});

const open = (view: { element: HTMLElement }): HTMLButtonElement =>
  view.element.querySelector('.dia__open') as HTMLButtonElement;
const body = (view: { element: HTMLElement }): HTMLElement =>
  view.element.querySelector('.dia__body') as HTMLElement;
const cells = (view: { element: HTMLElement }): string[] =>
  [...view.element.querySelectorAll('.dia__cell-value')].map((cell) => cell.textContent ?? '');

/**
 * The circuit drawing on the start page.
 *
 * It makes two claims at once — here is how the board works, and here it is
 * working — and the tests are about the second one, because the first is only a
 * picture. A drawing that animated whether or not anything was sending, or that
 * read the serial line its own way, would be a demonstration that cannot fail,
 * which is the same as no demonstration.
 */
describe('the circuit, drawn', () => {
  it('is folded away until it is asked for', () => {
    const view = createBoardDiagram();

    expect(body(view).hasAttribute('hidden')).toBe(true);
    open(view).click();
    expect(body(view).hasAttribute('hidden')).toBe(false);
    expect(open(view).getAttribute('aria-expanded')).toBe('true');
  });

  it('draws the three wires the project actually uses, and leaves D0 alone', () => {
    // The drawing has to be of *this* circuit. A fourth wire here would be a
    // picture of a different project.
    const view = createBoardDiagram();
    const svg = view.element.querySelector('svg')?.outerHTML ?? '';

    for (const pin of ['A0', 'G', '+', 'D0', '5V', 'GND']) {
      expect(svg).toContain(`>${pin}<`);
    }
    expect(view.element.querySelector('.dia__wire--power')).not.toBeNull();
    expect(view.element.querySelector('.dia__wire--ground')).not.toBeNull();
    expect(view.element.querySelector('.dia__wire--signal')).not.toBeNull();
    // Three wires and no more.
    expect(view.element.querySelectorAll('.dia__wire')).toHaveLength(3);
    // And D0 is drawn as what it is: unconnected.
    expect(view.element.querySelector('.dia__pin--idle')).not.toBeNull();
  });

  it('stays still until a board is actually sending', () => {
    // **The one that matters.** A drawing that animated regardless would prove
    // only that somebody can write a keyframe.
    const view = createBoardDiagram();

    expect(view.element.classList.contains('dia--live')).toBe(false);
    expect(cells(view)).toEqual(['—', '—', '—']);

    view.show(monitor(['R 412 56 530'], 88));

    expect(view.element.classList.contains('dia--live')).toBe(true);
  });

  it('shows the board\u2019s own three numbers, read the game\u2019s own way', () => {
    // Parsed with `parseReading`, the same function the effects go through — a
    // drawing with its own parser could show numbers the game never saw.
    const view = createBoardDiagram();

    view.show(monitor(['R 412 56 530'], 88));

    expect(cells(view)).toEqual(['412', '56', '530']);
    expect(view.element.querySelector('.dia__readout')?.textContent).toBe('R 412 56 530');
    expect(view.element.querySelector('.dia__label')?.textContent).toContain('أردوينو محاكى');
    expect(view.element.querySelector('.dia__label')?.textContent).toContain('88');
  });

  it('keeps the readout left to right', () => {
    // A serial line read right-to-left is not the line the board sent.
    const view = createBoardDiagram();

    expect(view.element.querySelector('.dia__readout')?.getAttribute('dir')).toBe('ltr');
  });

  it('goes still again the moment the board stops', () => {
    const view = createBoardDiagram();

    view.show(monitor(['R 412 56 530']));
    view.show(undefined);

    expect(view.element.classList.contains('dia--live')).toBe(false);
    expect(cells(view)).toEqual(['—', '—', '—']);
  });
});

describe('the drawing and the bench', () => {
  it('is fed by the bench rather than opening a microphone of its own', async () => {
    // Two things asking Android for the microphone fight over it. So the
    // drawing is shown exactly what the bench is already reading — which is
    // also why it cannot show numbers nobody measured.
    const ears = {
      isOpen: true,
      refusedBecause: undefined,
      monitor: monitor(['R 400 56 520'], 7),
      start: () => Promise.resolve(true),
      read: () => ({ level: 0.4, clap: false, snap: false, blow: 0, whistle: 0 }),
      release: () => {},
      stop: () => {},
      dispose: () => {},
    };
    localStorage.setItem('ar-voice-animals:room-sense', 'simulated');
    const bench = createBoardBench(logger(), () => ears as unknown as RoomSense);
    bench.retune();

    const seen: (BoardMonitor | undefined)[] = [];
    bench.watch((snapshot) => seen.push(snapshot));

    (bench.element.querySelector('.bench__run') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(seen.some((snapshot) => snapshot?.lines.at(-1) === 'R 400 56 520')).toBe(true);

    // And it is told when the board stops, so the drawing goes still.
    bench.stop();
    expect(seen.at(-1)).toBeUndefined();
    localStorage.clear();
  });

  it('is mounted beside the bench, on the start page', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const menu = readFileSync(join(process.cwd(), 'src/ui/screens/MenuScreen.ts'), 'utf8');

    expect(menu).toContain('createBoardDiagram()');
    expect(menu).toContain('bench.watch(diagram.show)');
  });
});
