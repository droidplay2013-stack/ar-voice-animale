import { describe, expect, it, vi } from 'vitest';
import { Group, Object3D } from 'three';

/**
 * The rule this file exists to hold: **nothing that awaits may touch a world it
 * did not start in.**
 *
 * A child who leaves the dog for the English quiz while the dog's model is
 * still downloading starts a new session. The load then finishes and, with the
 * old guard — "is a session running? is there a stage?" — happily added a
 * three-dimensional dog to the middle of an English lesson. Both questions were
 * true. Neither was the right one.
 *
 * Modelled here rather than driven through `Game`, which needs WebGL, an XR
 * session and a network: the bug is in the *shape* of the guard, and that is
 * what is reproduced.
 */

/** The old guard and the new one, side by side over the same sequence. */
class Loader {
  running = false;
  stage: Object3D | undefined;
  generation = 0;
  readonly added: string[] = [];

  start(): void {
    this.running = true;
    this.generation++;
    this.stage = new Group();
  }

  stop(): void {
    this.running = false;
    this.generation++;
    this.stage = undefined;
  }

  /** What the code used to do. */
  async loadTheOldWay(name: string, download: Promise<void>): Promise<void> {
    await download;
    if (!this.running || !this.stage) return;
    this.added.push(name);
  }

  /** What it does now. */
  async load(name: string, download: Promise<void>): Promise<void> {
    const session = this.generation;
    await download;
    if (!this.running || !this.stage || this.generation !== session) return;
    this.added.push(name);
  }
}

describe('a load that outlives its session', () => {
  it('is the bug: the old guard let the dog into the next mode', async () => {
    const loader = new Loader();
    let finish = (): void => {};
    const download = new Promise<void>((resolve) => {
      finish = resolve;
    });

    loader.start();
    const pending = loader.loadTheOldWay('dog', download);
    loader.stop();
    loader.start();
    finish();
    await pending;

    // Kept as a demonstration, not as a wish: this is what shipped, and the
    // test below is only meaningful next to it.
    expect(loader.added).toEqual(['dog']);
  });

  it('is refused once the guard asks which session', async () => {
    const loader = new Loader();
    let finish = (): void => {};
    const download = new Promise<void>((resolve) => {
      finish = resolve;
    });

    loader.start();
    const pending = loader.load('dog', download);
    loader.stop();
    loader.start();
    finish();
    await pending;

    expect(loader.added).toEqual([]);
  });

  it('still lets a load finish into the session that asked for it', async () => {
    const loader = new Loader();
    let finish = (): void => {};
    const download = new Promise<void>((resolve) => {
      finish = resolve;
    });

    loader.start();
    const pending = loader.load('dog', download);
    finish();
    await pending;

    // The guard must not be so strict that the ordinary case stops working.
    expect(loader.added).toEqual(['dog']);
  });
});

describe('the guard is actually in Game', () => {
  it('compares a captured generation after the download', async () => {
    const source = await import('node:fs').then((fs) =>
      fs.readFileSync('src/app/Game.ts', 'utf8'),
    );

    // The model above proves the shape is right. This proves the shape is used
    // — a hand-rolled model of a fix is not the fix.
    expect(source).toContain('const session = this.sessionGeneration;');
    expect(source).toContain('this.sessionGeneration !== session');
    vi.restoreAllMocks();
  });
});
