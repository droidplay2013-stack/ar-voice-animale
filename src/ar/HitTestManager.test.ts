import { describe, expect, it, vi } from 'vitest';
import { HitTestManager } from './HitTestManager';
import { EventBus } from '@/core/EventBus';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import type { GameEvents } from '@/core/events/GameEvents';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());
const matrixAt = (x: number, y: number, z: number): Float32Array =>
  Float32Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);

/** A session that can hit test, and a frame that reports one hit. */
function createSession(): XRSession {
  return {
    requestReferenceSpace: async () => ({}) as XRReferenceSpace,
    requestHitTestSource: async () => ({ cancel: () => undefined }) as unknown as XRHitTestSource,
  } as unknown as XRSession;
}

function createFrame(
  hit: Float32Array | null,
  createAnchor?: () => Promise<XRAnchor>,
  viewer = { x: 0, y: 0, z: 0 },
): XRFrame {
  const results = hit
    ? [{ getPose: () => ({ transform: { matrix: hit } }), ...(createAnchor ? { createAnchor } : {}) }]
    : [];
  return {
    getHitTestResults: () => results,
    getViewerPose: () => ({ transform: { position: viewer } }),
  } as unknown as XRFrame;
}

/** Lets the source request settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

describe('HitTestManager', () => {
  it('reports a surface once found, and its distance', async () => {
    const bus = new EventBus<GameEvents>();
    const found = vi.fn();
    bus.on('ar:surface-found', found);
    const manager = new HitTestManager(bus, silent());
    manager.start(createSession());
    await settle();

    const hit = manager.read(createFrame(matrixAt(0, 0, -2)), {} as XRReferenceSpace);

    expect(hit?.distance).toBeCloseTo(2);
    expect(found).toHaveBeenCalledTimes(1);
    manager.dispose();
  });

  it('measures from the viewer, not from where the session began', async () => {
    const bus = new EventBus<GameEvents>();
    const manager = new HitTestManager(bus, silent());
    manager.start(createSession());
    await settle();

    // A child sitting at a desk: their eyes are 1.15 m up, the desk top is
    // 0.75 m up and 0.75 m away. Measured from the reference space's origin —
    // the floor where they started — that desk reads as over a metre away,
    // because most of the "distance" is the child's own height. Measured from
    // the viewer it is the arm's length it really is.
    const hit = manager.read(
      createFrame(matrixAt(0, 0.75, -0.75), undefined, { x: 0, y: 1.15, z: 0 }),
      {} as XRReferenceSpace,
    );

    expect(hit?.distance).toBeCloseTo(0.85, 1);
    manager.dispose();
  });

  it('announces found and lost exactly on change, never per frame', async () => {
    const bus = new EventBus<GameEvents>();
    const found = vi.fn();
    const lost = vi.fn();
    bus.on('ar:surface-found', found);
    bus.on('ar:surface-lost', lost);
    const manager = new HitTestManager(bus, silent());
    manager.start(createSession());
    await settle();

    const space = {} as XRReferenceSpace;
    for (let i = 0; i < 5; i++) manager.read(createFrame(matrixAt(0, 0, -1)), space);
    for (let i = 0; i < 5; i++) manager.read(createFrame(null), space);

    // Ten frames, two facts. A per-frame event would make the HUD flicker and
    // bury anything else on the bus.
    expect(found).toHaveBeenCalledTimes(1);
    expect(lost).toHaveBeenCalledTimes(1);
    manager.dispose();
  });

  it('survives a browser that cannot hit test at all', async () => {
    const bus = new EventBus<GameEvents>();
    const manager = new HitTestManager(bus, silent());

    // `requestHitTestSource` is an optional member of the spec. A browser
    // without it must still get a playable game, not an exception.
    manager.start({} as XRSession);
    await settle();

    expect(manager.read(createFrame(matrixAt(0, 0, -1)), {} as XRReferenceSpace)).toBeUndefined();
    expect(manager.isAnchored).toBe(false);
    manager.dispose();
  });

  it('anchors to a surface when the browser allows it', async () => {
    const bus = new EventBus<GameEvents>();
    const manager = new HitTestManager(bus, silent());
    manager.start(createSession());
    await settle();
    const anchorSpace = {} as XRSpace;
    const hit = manager.read(
      createFrame(matrixAt(0, 0, -1), async () => ({ anchorSpace }) as XRAnchor),
      {} as XRReferenceSpace,
    );

    await expect(manager.anchorTo(hit!)).resolves.toBe(true);
    expect(manager.isAnchored).toBe(true);
    manager.dispose();
  });

  it('reports failure rather than throwing when anchors are unavailable', async () => {
    const bus = new EventBus<GameEvents>();
    const manager = new HitTestManager(bus, silent());
    manager.start(createSession());
    await settle();
    const hit = manager.read(createFrame(matrixAt(0, 0, -1)), {} as XRReferenceSpace);

    // No `createAnchor` on the result: the scene still gets placed, it simply
    // drifts, exactly as everything did before anchors were used.
    await expect(manager.anchorTo(hit!)).resolves.toBe(false);
    expect(manager.isAnchored).toBe(false);
    manager.dispose();
  });

  it('follows the anchor as the device corrects the room', async () => {
    const bus = new EventBus<GameEvents>();
    const manager = new HitTestManager(bus, silent());
    manager.start(createSession());
    await settle();
    const anchorSpace = {} as XRSpace;
    const hit = manager.read(
      createFrame(matrixAt(0, 0, -1), async () => ({ anchorSpace }) as XRAnchor),
      {} as XRReferenceSpace,
    );
    await manager.anchorTo(hit!);

    const corrected = matrixAt(0.03, 0, -1.01);
    const frame = { getPose: () => ({ transform: { matrix: corrected } }) } as unknown as XRFrame;

    // That movement is the anchor doing its job: the device has decided the
    // table is three centimetres from where it first thought.
    expect(manager.anchorPose(frame, {} as XRReferenceSpace)).toBe(corrected);
    manager.dispose();
  });
});
