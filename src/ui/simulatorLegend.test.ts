import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountSimulatorLegend } from './simulatorLegend';

describe('the keys shown to a visitor on a desktop', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  it('says what every key does, and that the room is not real', () => {
    mountSimulatorLegend(document.body);
    const legend = document.querySelector('.legend') as HTMLElement;
    expect(legend).toBeTruthy();
    // The one thing a visitor cannot work out for themselves.
    expect(legend.textContent).toContain('محاكاة');
    // Each key has a word next to it; a key with no explanation is a riddle.
    const rows = legend.querySelectorAll('.legend__row');
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) {
      expect(row.querySelector('.legend__keys')?.textContent?.trim()).toBeTruthy();
      expect(row.querySelector('.legend__what')?.textContent?.trim()).toBeTruthy();
    }
  });

  it('can be dismissed, and goes away on its own', () => {
    vi.useFakeTimers();
    mountSimulatorLegend(document.body);
    const legend = document.querySelector('.legend') as HTMLElement;
    expect(legend.classList.contains('legend--visible')).toBe(true);

    vi.advanceTimersByTime(14_000);
    expect(legend.classList.contains('legend--visible')).toBe(false);
    // And out of the layout, so it cannot swallow a tap meant for the scene.
    vi.advanceTimersByTime(500);
    expect(document.querySelector('.legend')).toBeNull();
    vi.useRealTimers();
  });

  it('is taken off the screen when the page is done with it', () => {
    const remove = mountSimulatorLegend(document.body);
    remove();
    expect(document.querySelector('.legend')).toBeNull();
  });

  it('is styled by every class it draws', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/ui/styles/main.css', 'utf-8');
    mountSimulatorLegend(document.body);
    const classes = new Set<string>();
    document.querySelectorAll('.legend, .legend *').forEach((node) => {
      node.classList.forEach((name) => classes.add(name));
    });
    for (const name of classes) {
      expect(css, `.${name} is drawn but never styled`).toContain(`.${name}`);
    }
  });
});
