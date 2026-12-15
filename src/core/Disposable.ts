/**
 * Anything that owns resources (DOM listeners, GPU buffers, audio nodes,
 * an XR session) implements this so the owner can tear it down deterministically.
 */
export interface Disposable {
  dispose(): void;
}

/** Collects disposables and releases them in reverse order of registration. */
export class DisposableStore implements Disposable {
  private readonly items: Disposable[] = [];
  private disposed = false;

  add<T extends Disposable>(item: T): T {
    if (this.disposed) {
      item.dispose();
      return item;
    }
    this.items.push(item);
    return item;
  }

  /** Convenience for ad-hoc cleanup callbacks (e.g. removeEventListener). */
  addFn(fn: () => void): void {
    this.add({ dispose: fn });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let i = this.items.length - 1; i >= 0; i--) {
      this.items[i]?.dispose();
    }
    this.items.length = 0;
  }
}
