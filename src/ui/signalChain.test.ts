import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { BoardMonitor } from '@/audio/RoomSense';
import { createSignalChain } from './signalChain';

const monitor = (lines: readonly string[], count = lines.length): BoardMonitor => ({
  label: 'أردوينو محاكى',
  lines,
  count,
});

describe('the simulator’s signal chain, drawn', () => {
  it('draws the path left to right, whatever the page direction is', () => {
    // A signal chain mirrored reads as the sound travelling backwards. The
    // captions inside the boxes are Arabic and read normally; only the order of
    // the boxes is fixed.
    const chain = createSignalChain();
    const row = chain.element.querySelector('.chain__row') as HTMLElement;

    expect(row.getAttribute('dir')).toBe('ltr');
  });

  it('names every step, from the child’s noise to Fofu', () => {
    const chain = createSignalChain();
    const names = [...chain.element.querySelectorAll('.chain__name')].map((n) => n.textContent);

    expect(names).toEqual([
      'صوت الطفل',
      'تحويل رقمي',
      'حساب الأردوينو',
      'سطر اللوحة',
      'فوفو',
    ]);
  });

  it('puts an arrow between the boxes and not at either end', () => {
    const chain = createSignalChain();
    const row = chain.element.querySelector('.chain__row') as HTMLElement;
    const kinds = [...row.children].map((c) => c.className);

    expect(kinds.filter((k) => k === 'chain__arrow')).toHaveLength(4);
    expect(kinds.at(0)).toBe('chain__stage');
    expect(kinds.at(-1)).toBe('chain__stage');
  });

  it('is still until a line actually arrives', () => {
    // The whole claim of the picture. A chain that animated on a timer would be
    // an animation; this one cannot move unless something is sending.
    const chain = createSignalChain();

    expect(chain.element.classList.contains('chain--live')).toBe(false);

    chain.show(monitor(['R 401 56 519']));
    expect(chain.element.classList.contains('chain--live')).toBe(true);

    chain.show(undefined);
    expect(chain.element.classList.contains('chain--live')).toBe(false);
  });

  it('shows the board’s own numbers, not a shape of them', () => {
    const chain = createSignalChain();
    const under = chain.element.querySelectorAll('.chain__under')[3] as HTMLElement;

    expect(under.textContent).toBe('R level zcr peak edge');

    chain.show(monitor(['R 8 3 14', 'R 401 56 519']));
    expect(under.textContent).toBe('R 401 56 519');
  });

  it('goes back to the empty shape when the board stops', () => {
    const chain = createSignalChain();
    const under = chain.element.querySelectorAll('.chain__under')[3] as HTMLElement;

    chain.show(monitor(['R 401 56 519']));
    chain.clear();

    expect(under.textContent).toBe('R level zcr peak edge');
    expect(chain.element.classList.contains('chain--live')).toBe(false);
  });

  it('reads the line with the game’s own parser', () => {
    // A drawing that read the line its own way could light a stage on a number
    // the game never saw, which is the one thing a demonstration must not be
    // able to do.
    const source = readFileSync(join(process.cwd(), 'src/ui/signalChain.ts'), 'utf8');

    expect(source).toContain("import { parseReading } from '@/audio/boardReadings'");
    expect(source).toContain('parseReading(last)');
  });

  it('survives a line the board never meant to send', () => {
    const chain = createSignalChain();
    const under = chain.element.querySelectorAll('.chain__under')[3] as HTMLElement;

    chain.show(monitor(['hello']));

    // Shown as sent rather than dropped: a line arrived, and hiding it would
    // make a misbehaving board look like a silent one.
    expect(under.textContent).toBe('hello');
    expect(chain.element.classList.contains('chain--live')).toBe(true);
  });

  it('stays lit without pulsing for an adult who asked for less motion', () => {
    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {\n  .menu > *'));

    expect(reduced).toContain('.chain--live .chain__stage');
    expect(reduced.slice(reduced.indexOf('.chain--live .chain__stage'))).toContain(
      'animation: none;',
    );
  });

  it('hides itself with the attribute, not with a class that something may beat', () => {
    // A `display` of its own would defeat the `hidden` attribute silently, and
    // the picture would sit under the microphone input where it means nothing.
    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');

    expect(css).toContain('.chain[hidden]');
  });
});
