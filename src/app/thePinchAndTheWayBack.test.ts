import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera } from 'three';
import type { FrameScheduler } from '@/core/Ticker';

const viewCamera = new PerspectiveCamera(55, 1, 0.05, 30);
const idleScheduler: FrameScheduler = { request: () => 1, cancel: () => undefined };

vi.mock('@/world/WorldRenderer', () => ({
  WorldRenderer: class {
    readonly camera = new PerspectiveCamera(55, 1, 0.05, 30);
    readonly viewCamera = viewCamera;
    readonly frameScheduler = { ...idleScheduler, dispose: () => undefined };
    isPresenting = false;
    attachSession = vi.fn(async (): Promise<void> => undefined);
    readTracking = (): boolean => false;
    render = (): void => undefined;
    dispose = (): void => undefined;
  },
}));

const { App } = await import('./App');

class FakeXRSession extends EventTarget {
  visibilityState: XRVisibilityState = 'visible';
  end = vi.fn(async (): Promise<void> => {
    this.dispatchEvent(new Event('end'));
  });
}

function press(root: HTMLElement, label: string): void {
  const button = [...root.querySelectorAll('button')].find((n) => n.textContent?.includes(label));
  if (!button) throw new Error(`no button matching "${label}"`);
  button.click();
}

/** The modes do not all word their way out the same: «رجوع» and «‹ خروج». */
function leave(root: HTMLElement): void {
  const back = root.querySelector<HTMLElement>('.hud__back');
  if (!back) throw new Error('no way out of this mode');
  back.click();
}

async function settle(): Promise<void> {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

/**
 * Two faults the child met in the same breath, both of them about the two
 * elements the page is made of: the canvas underneath and the HTML over it.
 */
describe('coming back to the start page', () => {
  for (const mode of ['ارسم لي', 'احزر الحرف العربي', 'العب مع الكلب']) {
    it(`survives leaving «${mode}»`, async () => {
      const session = new FakeXRSession();
      const root = document.createElement('div');
      document.body.appendChild(root);
      // A 2D context good enough for the glyph rasteriser: every drawing call
      // a no-op, and real pixel buffers so the distance field has something to
      // walk. jsdom has none of its own.
      const make2d = (): unknown => {
        const store = new Map<string, unknown>();
        const target: Record<string, unknown> = {
          createImageData: (w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
            width: w,
            height: h,
          }),
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(w * h * 4),
            width: w,
            height: h,
          }),
          putImageData: () => undefined,
          measureText: () => ({ width: 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
          createLinearGradient: () => ({ addColorStop: () => undefined }),
          createRadialGradient: () => ({ addColorStop: () => undefined }),
        };
        return new Proxy(target, {
          get: (t, key: string) =>
            key in t ? t[key] : store.has(key) ? store.get(key) : () => undefined,
          set: (_t, key: string, value) => (store.set(key, value), true),
        });
      };
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
        ((kind: string) => (kind === '2d' ? make2d() : {})) as never,
      );
      Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
      Object.defineProperty(navigator, 'xr', {
        configurable: true,
        value: { isSessionSupported: async () => true, requestSession: vi.fn(async () => session) },
      });

      (globalThis as Record<string, unknown>)['Path2D'] = class {
        addPath(): void {}
        moveTo(): void {}
        lineTo(): void {}
        closePath(): void {}
        arc(): void {}
        rect(): void {}
        quadraticCurveTo(): void {}
        bezierCurveTo(): void {}
        roundRect(): void {}
        ellipse(): void {}
      };

      const errors: unknown[] = [];
      const onError = (e: ErrorEvent): void => void errors.push(e.error ?? e.message);
      window.addEventListener('error', onError);

      const app = new App(root);
      await app.start();
      press(root, mode);
      await settle();
      leave(root);
      await settle();

      expect(errors).toEqual([]);
      expect(root.querySelector('.menu')).not.toBeNull();

      window.removeEventListener('error', onError);
      app.dispose();
      root.remove();
      Reflect.deleteProperty(navigator, 'xr');
    });
  }

  it('resizes the scene when two fingers are put on the screen', async () => {
    // **The test that was missing.** `pinchZoom` was covered in full and
    // passed; it was installed on the canvas, which in a session the browser
    // does not hit-test at all — and in the preview sits behind the HTML. So
    // every finger went to the overlay and the gesture did nothing, and
    // nothing in the suite noticed, because nothing drove it from the page.
    const session = new FakeXRSession();
    const root = document.createElement('div');
    document.body.appendChild(root);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.defineProperty(navigator, 'xr', {
      configurable: true,
      value: { isSessionSupported: async () => true, requestSession: vi.fn(async () => session) },
    });

    const app = new App(root);
    const sizes: number[] = [];
    app.events.on('ar:scene-scale', ({ value }) => sizes.push(value));
    await app.start();
    press(root, 'العب مع الكلب');
    await settle();

    const overlay = root.querySelector<HTMLElement>('.ui-layer');
    expect(overlay).not.toBeNull();
    // Put down on the HUD itself, as a child's fingers land: anywhere but a
    // button. The event bubbles to whatever is listening.
    const screen = root.querySelector<HTMLElement>('.screen--overlay') ?? overlay!;
    const send = (type: string, id: number, x: number): void => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { pointerId: id, clientX: x, clientY: 300 });
      screen.dispatchEvent(event);
    };
    send('pointerdown', 1, 180);
    send('pointerdown', 2, 220);
    send('pointermove', 2, 320);

    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.at(-1)).toBeGreaterThan(1);

    app.dispose();
    root.remove();
    Reflect.deleteProperty(navigator, 'xr');
  });
});
