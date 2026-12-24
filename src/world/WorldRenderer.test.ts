import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameContext } from '@/app/GameContext';

const made: FakeRenderer[] = [];

class FakeRenderer {
  readonly domElement = document.createElement('canvas');
  readonly shadowMap = { enabled: false };
  readonly xr = { enabled: false, isPresenting: false };
  readonly info = { memory: { geometries: 0, textures: 0 } };
  readonly renderLists = { dispose: vi.fn() };
  lost = false;
  dispose = vi.fn();
  clear = vi.fn();
  setAnimationLoop = vi.fn();
  setClearAlpha = vi.fn();
  setPixelRatio = vi.fn();
  setSize = vi.fn();
  getPixelRatio = (): number => 1;
  getContext = (): { isContextLost: () => boolean } => ({ isContextLost: () => this.lost });
  constructor() {
    made.push(this);
  }
}

vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  WebGLRenderer: FakeRenderer,
}));

const logger = { child: () => logger, info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
const context = {
  logger,
  bus: { emit: vi.fn() },
  config: {
    rendering: {
      antialias: true,
      shadows: false,
      maxPixelRatio: 2,
      camera: { fov: 50, near: 0.1, far: 50 },
    },
  },
} as unknown as GameContext;

/**
 * «بعد ان تلعب مع فوفو اريد احيانا الرجوع لاذهب لفقرة اخرى فيعلق ويعطي خطا القطة
 * الحزينة»: every mode opened a graphics context and none gave it back.
 */
describe('one graphics context for the whole visit', () => {
  let open: () => Promise<{ dispose(): void }>;

  beforeEach(async () => {
    made.length = 0;
    vi.resetModules();
    const { WorldRenderer } = await import('./WorldRenderer');
    open = () => Promise.resolve(new WorldRenderer(document.createElement('div'), context));
  });

  it('is used again by every mode after the first', async () => {
    for (let visit = 0; visit < 6; visit++) (await open()).dispose();
    expect(made).toHaveLength(1);
    expect(made[0]?.dispose).not.toHaveBeenCalled();
  });

  it('wipes the last picture, so the next mode does not open on it', async () => {
    (await open()).dispose();
    expect(made[0]?.clear).toHaveBeenCalled();
    expect(made[0]?.domElement.isConnected).toBe(false);
  });

  it('is replaced when the phone has taken it away', async () => {
    (await open()).dispose();
    made[0]!.lost = true;
    await open();
    expect(made).toHaveLength(2);
  });

  it('is not kept while a camera session still holds it', async () => {
    const world = await open();
    made[0]!.xr.isPresenting = true;
    world.dispose();
    expect(made[0]?.dispose).toHaveBeenCalled();
    await open();
    expect(made).toHaveLength(2);
  });

  it('is never shared by two worlds at once', async () => {
    await open();
    await open();
    expect(made).toHaveLength(2);
  });
});
