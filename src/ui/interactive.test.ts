import { describe, expect, it } from 'vitest';
import { isInterfaceTarget } from './interactive';

/**
 * Whether a pointer landed on a control or on the room.
 *
 * **The predicate existed twice and the copies disagreed.** The simulator had
 * one and used it to leave native dragging alone on sliders; the real session
 * had none, so WebXR's `select` — which fires for a press anywhere on the
 * screen, DOM overlay included — turned every button press into a tap on the
 * room: the scene moved to wherever the phone pointed and the dog was put back
 * where it started. «عند الضغط على أي زر يأخذ كأنه تتش للشاشة فيحرك المشهد».
 */
function inside(html: string, selector: string): EventTarget {
  const host = document.createElement('div');
  host.innerHTML = html;
  const found = host.querySelector(selector);
  if (!found) throw new Error(`no ${selector} in the fixture`);
  return found;
}

describe('a press on a control is not a tap on the room', () => {
  it('claims every control the HUD actually has', () => {
    const controls: readonly (readonly [string, string])[] = [
      ['<button class="mic mic--button"><span class="mic__text">كلّمه</span></button>', '.mic__text'],
      ['<button class="hud__back">خروج</button>', '.hud__back'],
      ['<nav class="hud__clips"><button class="clip">اجلس</button></nav>', '.clip'],
      ['<div class="dials"><button class="dials__open">🎤</button></div>', '.dials__open'],
      ['<div class="tuning"><input type="range" /></div>', 'input'],
    ];

    for (const [html, selector] of controls) {
      expect(isInterfaceTarget(inside(html, selector)), `${selector} is not claimed`).toBe(true);
    }
  });

  it('claims the padding of a panel a finger travels inside', () => {
    // A slider released over its own tray's border is not a tap on the room,
    // and neither is the gap between two dials.
    expect(isInterfaceTarget(inside('<div class="dials"><div class="dials__tray"></div></div>', '.dials__tray'))).toBe(true);
    expect(isInterfaceTarget(inside('<div class="tuning"><div class="tuning__rows"></div></div>', '.tuning__rows'))).toBe(true);
  });

  it('leaves the room itself alone, which is the whole point', () => {
    // The overlay's own backdrop is where a tap *should* move the scene. A
    // predicate that claimed it would break placing the scene altogether,
    // which is worse than what it was written to fix.
    expect(isInterfaceTarget(inside('<section class="screen screen--overlay hud"></section>', '.hud'))).toBe(false);
    expect(isInterfaceTarget(inside('<div><p class="guide-line">مرحبا</p></div>', '.guide-line'))).toBe(false);
    expect(isInterfaceTarget(null)).toBe(false);
  });
});
