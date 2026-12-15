import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { mountTuningPanel } from './TuningPanel';

/**
 * Where the calibration panel is mounted, and why it is not a detail.
 *
 * WebXR composites **exactly one element** over the camera — the `dom-overlay`
 * root. Anything outside it is simply not on screen in AR. The panel used to
 * sit on `document.body` to keep `UIManager` from wiping it, which meant the
 * sizes it calibrates could be judged everywhere except the one place they
 * matter: on a real surface, at real distance, through a camera.
 */
describe('the calibration panel', () => {
  it('mounts into whatever root it is given', () => {
    const root = document.createElement('div');
    root.className = 'ui-layer';
    document.body.append(root);

    const panel = mountTuningPanel(new EventBus<GameEvents>(), root);

    expect(root.querySelector('.tuning')).not.toBeNull();
    expect(document.body.querySelector(':scope > .tuning')).toBeNull();
    panel.dispose();
    root.remove();
  });

  it('survives a screen being swapped beneath it', () => {
    const root = document.createElement('div');
    document.body.append(root);
    const screen = document.createElement('section');
    root.append(screen);

    const panel = mountTuningPanel(new EventBus<GameEvents>(), root);
    // What `UIManager` actually does between screens: it removes its own
    // element, never the layer's other children.
    screen.remove();

    expect(root.querySelector('.tuning')).not.toBeNull();
    panel.dispose();
    root.remove();
  });

  it('is handed the overlay root by the entry point', () => {
    const main = readFileSync('src/main.ts', 'utf8');

    // The two tests above prove the panel goes where it is told. This proves it
    // is told the right place — a panel that mounts correctly into the wrong
    // element is exactly the bug this file exists for.
    expect(main).toContain('app.overlayRoot');
  });

  it('exposes the overlay root from the same element AR is given', () => {
    const app = readFileSync('src/app/App.ts', 'utf8');

    // One element, used for both. If these ever diverge the panel is composited
    // over nothing and nobody finds out until they pick up a phone.
    expect(app).toContain('this.overlay = uiLayer;');
    expect(app).toContain('new ARManager(context, { overlayRoot: uiLayer })');
  });
});
