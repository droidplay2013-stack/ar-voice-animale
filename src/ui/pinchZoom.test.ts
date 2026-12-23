import { describe, expect, it, vi } from 'vitest';
import { installPinchZoom } from './pinchZoom';

/**
 * Two fingers resizing the scene, the way two fingers resize a photograph.
 *
 * The gesture every child already knows, and the reason it needs guarding: the
 * scene is *placed* by a tap, and a pinch is made of taps.
 */
function rig(start = 1) {
  const target = document.createElement('div');
  document.body.append(target);
  const seen: number[] = [];
  let scale = start;
  const pinch = installPinchZoom(target, {
    current: () => scale,
    onScale: (value) => {
      scale = value;
      seen.push(value);
    },
  });

  const send = (type: string, id: number, x: number, y = 0): void => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(event, { pointerId: id, clientX: x, clientY: y });
    target.dispatchEvent(event);
  };

  return {
    seen,
    pinch,
    scale: () => scale,
    down: (id: number, x: number) => send('pointerdown', id, x),
    move: (id: number, x: number) => send('pointermove', id, x),
    up: (id: number, x: number) => send('pointerup', id, x),
    wheel: (deltaY: number, ctrlKey: boolean) => {
      const event = new Event('wheel', { bubbles: true, cancelable: true });
      Object.assign(event, { deltaY, ctrlKey });
      target.dispatchEvent(event);
      return event;
    },
    dispose: () => {
      pinch.dispose();
      target.remove();
    },
  };
}

describe('pinching the scene bigger and smaller', () => {
  it('ignores one finger, because one finger is how the scene is placed', () => {
    const r = rig();

    r.down(1, 100);
    r.move(1, 400);

    // A tap chooses the surface. If a single drag resized the scene, every
    // attempt to put it somewhere would also change its size.
    expect(r.seen).toEqual([]);
    r.dispose();
  });

  it('grows the scene as the fingers spread and shrinks it as they close', () => {
    const r = rig();
    r.down(1, 100);
    r.down(2, 200);

    r.move(2, 300);
    const spread = r.scale();
    expect(spread).toBeGreaterThan(1);

    r.move(2, 150);
    expect(r.scale()).toBeLessThan(spread);
    r.dispose();
  });

  it('measures each move from the last one, so a long pinch keeps going', () => {
    // Measured from where the fingers started instead, the scene would stop
    // responding the moment the gesture had been counted once — and two pinches
    // in a row could never take it further than one.
    const r = rig();
    r.down(1, 100);
    r.down(2, 200);

    r.move(2, 300);
    const once = r.scale();
    r.move(2, 400);

    expect(r.scale()).toBeGreaterThan(once);
    r.dispose();
  });

  it('ignores a hand that is merely resting', () => {
    const r = rig();
    r.down(1, 100);
    r.down(2, 200);

    // A pixel of jitter from a still finger, which is what glass reports. The
    // scene must not hum.
    r.move(2, 200.4);

    expect(r.seen).toEqual([]);
    r.dispose();
  });

  it('answers a small pinch with a small change', () => {
    // «مو مجرد بنش صغير يكبر او يصغر بشكل مبالغ فيه». The range worth having is
    // a factor of twenty end to end and a phone is four hundred pixels wide, so
    // tracking the fingers exactly — right for a photograph, where the thing
    // being pinched *is* the screen — spent the whole range on one comfortable
    // grip and left no way to ask for a little more.
    const r = rig();
    r.down(1, 180);
    r.down(2, 220);

    // A centimetre of spread, near enough: forty pixels to sixty.
    r.move(2, 240);

    expect(r.scale()).toBeGreaterThan(1);
    expect(r.scale()).toBeLessThan(1.25);
    r.dispose();
  });

  it('still reaches the far end of the range, over a gesture or two', () => {
    // The other half of the same judgement: fine is not the same as useless. A
    // control nobody can reach the end of is as bad as one that overshoots.
    const r = rig();
    r.down(1, 200);
    r.down(2, 210);
    for (let i = 1; i <= 30; i++) r.move(2, 210 + i * 12);

    expect(r.scale()).toBeGreaterThan(2);
    r.dispose();
  });

  it('will not scroll the scene out of sight', () => {
    const r = rig();
    r.down(1, 100);
    r.down(2, 110);

    for (let i = 0; i < 40; i++) r.move(2, 110 + i * 60);

    expect(r.scale()).toBeLessThanOrEqual(4);
    r.dispose();
  });

  it('counts as pinching until just after the fingers are gone', () => {
    // `select` — the event that places the scene — arrives *after* the pointer
    // is up, because it is the end of the gesture. A flag cleared on
    // `pointerup` is already false by the time placement asks, and the scene the
    // child was resizing jumps to wherever the phone was pointing.
    const r = rig();
    expect(r.pinch.isPinching).toBe(false);

    r.down(1, 100);
    expect(r.pinch.isPinching).toBe(false);
    r.down(2, 200);
    expect(r.pinch.isPinching).toBe(true);

    r.up(2, 200);
    r.up(1, 100);
    expect(r.pinch.isPinching).toBe(true);

    vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 5000);
    expect(r.pinch.isPinching).toBe(false);
    vi.restoreAllMocks();
    r.dispose();
  });

  it('survives a third finger', () => {
    const r = rig();
    r.down(1, 100);
    r.down(2, 200);
    r.down(3, 300);
    r.up(3, 300);

    // Re-based rather than abandoned: lifting one finger of three has to leave
    // a working pinch, not a dead one.
    r.move(2, 320);
    expect(r.seen.length).toBeGreaterThan(0);
    r.dispose();
  });

  it('takes a trackpad pinch and leaves an ordinary scroll alone', () => {
    const r = rig();

    const plain = r.wheel(-120, false);
    expect(r.seen).toEqual([]);
    expect(plain.defaultPrevented).toBe(false);

    // A trackpad pinch is a ctrl-wheel, which browsers have reported for
    // twenty years. The simulator on a laptop gets the real gesture rather
    // than an approximation of it.
    const pinched = r.wheel(-120, true);
    expect(r.scale()).toBeGreaterThan(1);
    expect(pinched.defaultPrevented).toBe(true);
    r.dispose();
  });

  it('lets go of the element', () => {
    const r = rig();
    r.pinch.dispose();

    r.down(1, 100);
    r.down(2, 200);
    r.move(2, 400);

    expect(r.seen).toEqual([]);
    r.dispose();
  });
});
