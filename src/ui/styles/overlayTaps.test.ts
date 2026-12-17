import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { EnglishScreen } from '@/ui/screens/EnglishScreen';
import { StudioScreen } from '@/ui/screens/StudioScreen';

/**
 * **Every button in the HUD has to opt back into taps.**
 *
 * `.screen--overlay` is `pointer-events: none`, so that a tap anywhere that is
 * not a control falls through to the canvas — in AR that is how the scene is
 * put down and moved. Each real control names itself `pointer-events: auto`.
 *
 * The microphone chip did not, from the day it stopped being a caption and
 * became a button. It was a `<button>` carrying a click handler, visible,
 * labelled «اضغط وتكلّم», and completely unclickable: the tap passed through
 * to the canvas underneath. Nothing could catch it — jsdom does no hit
 * testing, so `button.click()` runs the handler whatever the stylesheet says,
 * and the handler, the event and the recogniser all worked perfectly.
 *
 * So this reads the stylesheet as text instead, and walks the buttons the
 * screens actually build. A control added to a HUD tomorrow is covered without
 * anyone remembering to list it here.
 */
const CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.css'), 'utf8');

/** Every class that is granted `pointer-events: auto` anywhere in the sheet. */
function classesThatTakeTaps(): Set<string> {
  const taking = new Set<string>();
  // Blocks are `selector { ... }`; nested at-rules do not wrap any of these.
  const blocks = CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g);
  for (const block of blocks) {
    const selector = block[1] ?? '';
    const body = block[2] ?? '';
    if (!/pointer-events:\s*auto/.test(body)) continue;
    for (const match of selector.matchAll(/\.([A-Za-z0-9_-]+)/g)) {
      if (match[1]) taking.add(match[1]);
    }
  }
  return taking;
}

function screens(): { name: string; root: HTMLElement }[] {
  const context = { bus: new EventBus<GameEvents>() } as unknown as GameContext;
  return [
    { name: 'the studio', root: new StudioScreen().mount(context) },
    { name: 'the letters quiz', root: new EnglishScreen().mount(context) },
  ];
}

describe('the HUD overlay lets its own controls be pressed', () => {
  it('grants pointer events to every button each HUD builds', () => {
    const taking = classesThatTakeTaps();
    // The sheet has to actually say it somewhere, or the assertion below would
    // pass by finding nothing to check against.
    expect(taking.size).toBeGreaterThan(3);

    for (const { name, root } of screens()) {
      const buttons = root.querySelectorAll('button');
      expect(buttons.length, `${name} builds no buttons`).toBeGreaterThan(0);
      for (const button of buttons) {
        const classes = [...button.classList];
        const opted = classes.some((className) => taking.has(className));
        expect(
          opted,
          `${name}: <button class="${classes.join(' ')}"> is inside ` +
            '`.screen--overlay`, which is `pointer-events: none`, and none of ' +
            'its classes take taps back. The tap falls through to the canvas.',
        ).toBe(true);
      }
    }
  });

  it('keeps the overlay itself transparent to taps', () => {
    // The other half of the pair: if this ever stops being true the test above
    // is checking an invariant that no longer matters, and would pass while
    // the canvas underneath stopped receiving anything at all.
    expect(CSS).toMatch(/\.screen--overlay\s*\{[^}]*pointer-events:\s*none/);
  });
});
