import { afterEach, describe, expect, it } from 'vitest';
import { installXRSimulator } from './XRSimulator';
import type { Disposable } from '@/core/Disposable';

/** The globals the simulator swaps. Restoring them is part of its contract. */
const globals = globalThis as Record<string, unknown>;

/** The viewer's pose, as three.js would read it out of a frame. */
async function viewerMatrix(session: XRSession): Promise<readonly number[]> {
  return new Promise((resolve) => {
    session.requestAnimationFrame((_time, frame) => {
      const pose = frame.getViewerPose({} as XRReferenceSpace) as unknown as {
        views: readonly { transform: { matrix: Float32Array } }[];
      };
      resolve([...(pose.views[0]?.transform.matrix ?? [])]);
    });
  });
}

/** A horizontal mouse drag, which is what turns the simulated phone. */
function drag(pixels: number): void {
  const move = new MouseEvent('pointermove', { bubbles: true });
  Object.defineProperty(move, 'movementX', { value: pixels });
  Object.defineProperty(move, 'movementY', { value: 0 });
  window.dispatchEvent(move);
}

describe('XRSimulator', () => {
  let installed: Disposable | undefined;

  afterEach(() => {
    installed?.dispose();
    installed = undefined;
  });

  it('presents itself as an AR-capable device, and only AR', async () => {
    installed = installXRSimulator();

    await expect(navigator.xr?.isSessionSupported('immersive-ar')).resolves.toBe(true);
    await expect(navigator.xr?.isSessionSupported('immersive-vr')).resolves.toBe(false);
  });

  it('grants a floor, because the simulated room has one', async () => {
    installed = installXRSimulator();

    const session = (await navigator.xr?.requestSession('immersive-ar', {
      optionalFeatures: ['local-floor'],
    })) as unknown as XRSession;

    await expect(session.requestReferenceSpace('local-floor')).resolves.toBeDefined();
  });

  it('refuses a reference space it cannot honour, the way a real session does', async () => {
    installed = installXRSimulator();
    const session = (await navigator.xr?.requestSession('immersive-ar')) as unknown as XRSession;

    // A simulator that says yes to everything hides exactly the bug that cost
    // us a session on the phone: `pickReferenceSpace` has to be exercised here.
    await expect(session.requestReferenceSpace('unbounded')).rejects.toMatchObject({
      name: 'NotSupportedError',
    });
  });

  it('reports the session ending, so the game returns to the menu', async () => {
    installed = installXRSimulator();
    const session = (await navigator.xr?.requestSession('immersive-ar')) as unknown as XRSession;
    let ended = 0;
    session.addEventListener('end', () => {
      ended += 1;
    });

    await session.end();
    await session.end();

    expect(ended).toBe(1);
  });

  it('forces the XRWebGLLayer path, the only one that can be simulated', () => {
    installed = installXRSimulator();

    // three.js reads `typeof XRWebGLBinding` once, when the renderer is built,
    // and takes the layers API when it exists — which hands out real textures
    // from a real compositor and cannot be faked.
    expect(globals['XRWebGLBinding']).toBeUndefined();
    expect(globals['XRWebGLLayer']).toBeDefined();
  });

  it('reports a framebuffer of null, so the session draws to the page', async () => {
    installed = installXRSimulator();
    const Layer = globals['XRWebGLLayer'] as new () => {
      framebuffer: unknown;
      getViewport(): { width: number; height: number };
    };

    const layer = new Layer();

    // null is the canvas's own framebuffer. Anything else and the simulated
    // session would render somewhere nobody can see.
    expect(layer.framebuffer).toBeNull();
    expect(layer.getViewport().width).toBeGreaterThan(0);
  });

  it('leaves the interface alone: a press on a control is not a look-drag', async () => {
    installed = installXRSimulator();
    const session = (await navigator.xr?.requestSession('immersive-ar')) as unknown as XRSession;
    const panel = document.createElement('div');
    panel.className = 'tuning';
    const slider = document.createElement('input');
    slider.type = 'range';
    panel.appendChild(slider);
    document.body.appendChild(panel);

    const before = await viewerMatrix(session);

    const press = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
    slider.dispatchEvent(press);
    drag(120);
    const after = await viewerMatrix(session);

    // Two failures in one: claiming the pointer turned the camera, and
    // preventDefault on it stopped the browser's own drag — which is why the
    // slider could not be moved with the mouse at all.
    expect(press.defaultPrevented).toBe(false);
    expect(after).toEqual(before);

    panel.remove();
  });

  it('still turns the camera when the press lands on the world', async () => {
    installed = installXRSimulator();
    const session = (await navigator.xr?.requestSession('immersive-ar')) as unknown as XRSession;

    const before = await viewerMatrix(session);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
    drag(120);
    const after = await viewerMatrix(session);

    expect(after).not.toEqual(before);
  });

  it('puts every global back on dispose', () => {
    const before = {
      xr: (navigator as { xr?: unknown }).xr,
      binding: globals['XRWebGLBinding'],
      layer: globals['XRWebGLLayer'],
      hadXr: 'xr' in navigator,
    };

    const simulator = installXRSimulator();
    simulator.dispose();

    // A half-removed simulator is worse than no simulator: the app would think
    // it has a device and then fail somewhere far from here.
    expect('xr' in navigator).toBe(before.hadXr);
    expect((navigator as { xr?: unknown }).xr).toBe(before.xr);
    expect(globals['XRWebGLBinding']).toBe(before.binding);
    expect(globals['XRWebGLLayer']).toBe(before.layer);
  });
});
