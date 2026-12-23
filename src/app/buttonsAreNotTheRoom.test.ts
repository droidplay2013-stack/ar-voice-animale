import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * What a press on a HUD control must not do.
 *
 * WebXR raises `select` for a press anywhere on the screen, the DOM overlay
 * included. The handler on it moves the scene to wherever the phone is pointing
 * and puts the dog back where it started — so every press of «اضغط لتتكلم», of
 * a clip button, of a dial, did both. «عند الضغط على أي زر يأخذ كأنه تتش
 * للشاشة فيحرك المشهد.»
 *
 * It is also why placement looked erratic everywhere: until somebody pinches,
 * each placement re-runs the size fit, so a HUD press while the phone pointed
 * at a far floor resized the whole room. «التموضع يكون أحياناً صغيراً جداً.»
 *
 * Read from the source because the wiring is inside `enterAR`, behind a real
 * XR session that jsdom cannot provide. The predicate itself has its own tests
 * in `ui/interactive.test.ts`, and the DOM side is covered by `overlayTaps`.
 */
const GAME = readFileSync('src/app/Game.ts', 'utf8');

describe('a press on a control is not a tap on the room', () => {
  it('cancels the XR select through the mechanism provided for it', () => {
    // `beforexrselect` is the DOM Overlay module's own answer to this, and the
    // one to rely on: it is fired on the overlay element under the pointer and
    // suppresses the session's `select` when cancelled.
    expect(GAME).toMatch(/addEventListener\('beforexrselect'/);
    expect(GAME).toMatch(/isInterfaceTarget\(event\.target\)\) event\.preventDefault\(\)/);
  });

  it('also remembers where the pointer went down, for a browser that does not', () => {
    // One property, and it covers a browser that raises no `beforexrselect`.
    // Captured on the way down, so a control that stops the event bubbling —
    // and several do, to keep a press from becoming a scroll — cannot hide it.
    expect(GAME).toMatch(/addEventListener\('pointerdown', onPointerDown, true\)/);
    expect(GAME).toMatch(/pressedAControl = isInterfaceTarget\(event\.target\)/);
  });

  it('still lets a tap on the room itself move the scene', () => {
    // The guard must be a guard and not a lock: tapping the room is how the
    // scene is placed at all, and how a stuck dog is put right.
    expect(GAME).toMatch(/this\.moveToSurface\(\);/);
    // And the remembered press is spent once, so one button tap cannot swallow
    // the next genuine tap on the floor.
    expect(GAME).toMatch(/pressedAControl = false;\s*\n\s*return;/);
  });

  it('keeps the listeners tied to the session they belong to', () => {
    expect(GAME).toMatch(/removeEventListener\('beforexrselect', onBeforeSelect\)/);
    expect(GAME).toMatch(/removeEventListener\('pointerdown', onPointerDown, true\)/);
  });
});
