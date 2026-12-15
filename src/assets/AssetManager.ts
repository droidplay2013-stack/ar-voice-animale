import type { AnimationClip, Group } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';

export interface LoadedModel {
  readonly scene: Group;
  readonly animations: readonly AnimationClip[];
}

export interface LoadProgress {
  readonly loaded: number;
  readonly total: number;
  /** 0..1, or -1 when the server does not report a content length. */
  readonly ratio: number;
}

/**
 * Loads and caches 3D assets. The only module that knows how bytes become a
 * scene graph — animals, stages and game logic just ask for a model by path.
 *
 * Everything it loads is bundled with the app (`public/assets/…`); nothing is
 * fetched from a third-party server at play time.
 */
export class AssetManager implements Disposable {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, Promise<LoadedModel>>();
  private readonly logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child('AssetManager');
  }

  /**
   * `path` is relative to `public/`, e.g. `assets/animals/dog/dog.gltf`.
   * Repeated calls for the same path share one network request.
   */
  loadModel(path: string, onProgress?: (progress: LoadProgress) => void): Promise<LoadedModel> {
    const cached = this.cache.get(path);
    if (cached) return cached;

    // BASE_URL keeps this correct when the game is deployed under a sub-path.
    const url = `${import.meta.env.BASE_URL}${path}`;
    const started = performance.now();

    const request = new Promise<LoadedModel>((resolve, reject) => {
      this.loader.load(
        url,
        (gltf) => {
          this.logger.info(`loaded ${path}`, {
            ms: Math.round(performance.now() - started),
            animations: gltf.animations.length,
          });
          resolve({ scene: gltf.scene, animations: gltf.animations });
        },
        (event) => {
          onProgress?.({
            loaded: event.loaded,
            total: event.total,
            ratio: event.total > 0 ? event.loaded / event.total : -1,
          });
        },
        (error) => {
          this.logger.error(`failed to load ${path}`, error);
          // A failed load must not poison the cache — a retry should be possible.
          this.cache.delete(path);
          reject(error instanceof Error ? error : new Error(String(error)));
        },
      );
    });

    this.cache.set(path, request);
    return request;
  }

  dispose(): void {
    this.cache.clear();
  }
}
