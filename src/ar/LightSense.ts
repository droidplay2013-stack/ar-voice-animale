import type { GameEventBus } from '@/app/GameContext';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';

/**
 * Reads the light in the child's actual room.
 *
 * This is the difference between a character that is *in* a room and one that
 * is drawn over a picture of one. Everything else we do to sell the illusion —
 * anchors, contact shadows, a hard silhouette — fails the moment a brilliant
 * genie floats in a dim bedroom, because nothing else there is that bright.
 * Matching the room's own light is what stops the eye rejecting it.
 *
 * `light-estimation` is an optional feature, and this class assumes it will
 * usually be missing: no probe means no events, and the scene keeps the neutral
 * lighting it was built with. Nothing waits on it and nothing breaks without it.
 */
/**
 * The slice of the light-estimation module this needs.
 *
 * Declared here rather than imported: `@types/webxr` does not cover it, because
 * light estimation is a separate optional module of the spec that not every
 * browser ships. Writing down only what is used keeps the guesswork small and
 * visible, instead of casting to `any` at each call.
 */
interface LightProbe {
  readonly probeSpace?: unknown;
}

interface LightEstimate {
  readonly primaryLightIntensity?: { x: number; y: number; z: number };
  /**
   * Where the room's brightest light is, as a unit vector in the probe's
   * space. The spec gives this alongside the intensity and it was going
   * unread, which is why the shadow sat directly under everything — the one
   * arrangement a real light almost never produces.
   */
  readonly primaryLightDirection?: { x: number; y: number; z: number };
}

interface LightCapableSession {
  requestLightProbe?: () => Promise<LightProbe>;
}

interface LightCapableFrame {
  getLightEstimate?: (probe: LightProbe) => LightEstimate | undefined;
}

export class LightSense implements Disposable {
  private readonly logger: Logger;
  private probe: LightProbe | undefined;
  private requesting = false;
  /** Last published intensity, so a steady room produces no events at all. */
  private published = -1;
  /** The smoothed direction, and the last one announced. */
  private readonly towards = { x: 0, y: 1, z: 0 };
  private readonly announced = { x: 0, y: 1, z: 0 };

  constructor(
    private readonly bus: GameEventBus,
    logger: Logger,
  ) {
    this.logger = logger.child('LightSense');
  }

  start(session: XRSession): void {
    if (this.probe || this.requesting) return;
    const capable = session as unknown as LightCapableSession;
    if (typeof capable.requestLightProbe !== 'function') {
      this.logger.info('no light estimation here; the scene keeps its own lighting');
      return;
    }

    this.requesting = true;
    void capable
      .requestLightProbe()
      .then((probe: LightProbe) => {
        this.probe = probe;
        this.logger.info('reading the room light');
      })
      .catch((error: unknown) => {
        this.logger.info('light estimation unavailable', error);
      })
      .finally(() => {
        this.requesting = false;
      });
  }

  /**
   * Publishes the room's brightness, on change only.
   *
   * The estimate jitters frame to frame as the camera's exposure hunts, so it
   * is smoothed and only announced when it has genuinely moved — a light that
   * flickers every frame is worse than one that is simply wrong.
   */
  read(frame: XRFrame): void {
    if (!this.probe) return;
    const estimate = (frame as unknown as LightCapableFrame).getLightEstimate?.(this.probe);
    if (!estimate) return;

    const primary = estimate.primaryLightIntensity;
    // Relative to a bright indoor room; the absolute units are not comparable
    // between devices, so only the ratio is ever used.
    const raw = primary ? (primary.x + primary.y + primary.z) / 3 : 1;
    const intensity = clamp(raw, 0.15, 2.5);

    const smoothed = this.published < 0 ? intensity : this.published * 0.92 + intensity * 0.08;

    // Where it comes from, smoothed the same way and for the same reason. A
    // direction that jitters moves every shadow in the scene each frame, which
    // is far more noticeable than a brightness that does.
    const from = estimate.primaryLightDirection;
    const lead = this.published < 0 ? 1 : 0.08;
    if (from) {
      this.towards.x += (from.x - this.towards.x) * lead;
      this.towards.y += (from.y - this.towards.y) * lead;
      this.towards.z += (from.z - this.towards.z) * lead;
    }

    const moved = Math.abs(smoothed - this.published) >= 0.02;
    const turned =
      Math.abs(this.towards.x - this.announced.x) >= 0.05 ||
      Math.abs(this.towards.z - this.announced.z) >= 0.05;
    if (!moved && !turned) return;

    this.published = smoothed;
    this.announced.x = this.towards.x;
    this.announced.y = this.towards.y;
    this.announced.z = this.towards.z;
    this.bus.emit('ar:light-changed', {
      intensity: smoothed,
      direction: { x: this.towards.x, y: this.towards.y, z: this.towards.z },
    });
  }

  dispose(): void {
    this.probe = undefined;
    this.published = -1;
    this.towards.x = 0;
    this.towards.y = 1;
    this.towards.z = 0;
    this.announced.x = 0;
    this.announced.y = 1;
    this.announced.z = 0;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
