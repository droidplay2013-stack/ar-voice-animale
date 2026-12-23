import { clampSceneScale } from '@/world/sceneScale';

/**
 * Two fingers on the screen resize the scene, the way two fingers resize a
 * photograph.
 *
 * **Why a gesture and not only a slider.** The slider is an adult's tool behind
 * a button, and the question it answers — is this scene the right size for this
 * table — is asked by whoever is holding the phone, while they are looking at
 * the table. «البينش بالإصبعين للداخل يصغّر المشهد والعكس للتكبير كما نفعل مع
 * الصور عادة». It is the one gesture every child already knows, and it needs no
 * reading.
 *
 * **Why it cannot be confused with placing the scene.** A tap on the screen is
 * how a surface is chosen, and that path is driven by `select` events from the
 * XR session, not by pointers — but the overlay sees both. So this counts
 * pointers and acts on exactly two: one finger is never a pinch, and a third
 * finger ends the gesture rather than confusing it.
 *
 * **Relative, never absolute.** Each move reports the ratio between the current
 * finger spread and the spread at the last report, applied to whatever the
 * scale is now. Absolute spread would mean the scene jumping to a size decided
 * by where the fingers happened to land, and two pinches in a row could not
 * take it further than one.
 */

/**
 * The smallest spread change worth reporting, as a ratio.
 *
 * Fingers resting on glass jitter by a pixel or two, and reporting that is a
 * scene that hums. Half a per cent is below what anybody can see and well above
 * what a still hand produces.
 */
const DEAD_BAND = 0.005;

/**
 * How much of the finger movement the scene takes, per gesture.
 *
 * **It was one, and one is too much here.** Tracking the fingers exactly is
 * right for a photograph, where the thing being pinched *is* the screen: the
 * picture must stay under the fingertips or the gesture feels broken. A scene
 * on a table is not that. What is being set is a size in the room, the range
 * worth having is a factor of twenty end to end, and a phone is four hundred
 * pixels wide — so exact tracking spent the whole range on one comfortable
 * pinch, «بنش صغير يكبر او يصغر بشكل مبالغ فيه», and there was no way to ask
 * for a small change at all.
 *
 * A half: the scale moves by the square root of the finger spread. A pinch from
 * a tight grip to a wide one, four times the spread, is twice the size rather
 * than four times it — so the same range now takes a couple of gestures and
 * every part of it can be stopped at. Fine control is the point; nobody resizes
 * a scene in a hurry.
 */
const FOLLOW = 0.5;

/**
 * How much one notch of a mouse wheel changes the size.
 *
 * For the simulator on a laptop, where the whole point is to exercise the same
 * code path with a mouse — see `XRSimulator`. A trackpad pinch arrives here as
 * a ctrl-wheel, which browsers have reported for twenty years, so a developer
 * on a laptop gets the real gesture and not an approximation of it.
 *
 * About eight per cent per notch, on the browsers that report 100 to 120 per
 * notch. Deliberately small, for the same reason as `FOLLOW`: a wheel is turned
 * in dozens of notches without thinking about it, so the per-notch step is the
 * resolution of the control and not its speed.
 */
const WHEEL_STEP = 0.0008;

export interface PinchZoomOptions {
  /** The scale now, asked for at the start of each gesture. */
  readonly current: () => number;
  /** Called with the new scale, as often as the fingers move. */
  readonly onScale: (value: number) => void;
}

export interface PinchZoom {
  /**
   * Whether a pinch is happening, or has just finished.
   *
   * **The scene is placed by a tap, and a pinch is made of taps.** Placement is
   * driven by the XR session's `select`, which fires once per transient input
   * source — so two fingers lifting off a pinch fire it twice, and the scene
   * the child was resizing jumps to wherever the phone happened to be pointing.
   * Whoever handles `select` asks this first.
   */
  readonly isPinching: boolean;
  dispose(): void;
}

/**
 * How long after the last finger lifts a pinch still counts, in milliseconds.
 *
 * `select` arrives *after* the pointer is up — it is the end of the gesture, not
 * its start — so a flag cleared on `pointerup` is already false by the time the
 * question is asked. A quarter of a second covers the gap on a phone and is far
 * shorter than the pause before anyone deliberately taps again.
 */
const PINCH_GRACE_MS = 250;

/** The distance between two pointers, in pixels. */
function spreadOf(points: Map<number, { x: number; y: number }>): number {
  const [a, b] = [...points.values()];
  if (!a || !b) return 0;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function installPinchZoom(target: HTMLElement, options: PinchZoomOptions): PinchZoom {
  const points = new Map<number, { x: number; y: number }>();
  let spread = 0;
  let scale = 0;
  let pinchedAt = 0;

  const begin = (): void => {
    spread = spreadOf(points);
    // Read at the start of each gesture rather than held across them: the
    // slider and the automatic fit both move the same number between gestures,
    // and a pinch that resumed from a stale copy would undo whichever of them
    // acted last.
    scale = options.current();
  };

  const onDown = (event: PointerEvent): void => {
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (points.size === 2) begin();
  };

  const onMove = (event: PointerEvent): void => {
    if (!points.has(event.pointerId)) return;
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (points.size !== 2 || spread <= 0) return;

    const now = spreadOf(points);
    if (now <= 0) return;
    const ratio = now / spread;
    if (Math.abs(ratio - 1) < DEAD_BAND) return;

    scale = clampSceneScale(scale * ratio ** FOLLOW);
    // The spread is re-based on every report, which is what makes a long
    // gesture add up: without it each move would be measured from where the
    // fingers started and the scene would stop responding once it had clamped
    // once.
    spread = now;
    options.onScale(scale);
  };

  const onUp = (event: PointerEvent): void => {
    if (points.size >= 2) pinchedAt = performance.now();
    points.delete(event.pointerId);
    // Re-based rather than cleared, so lifting one finger of three leaves a
    // working pinch instead of a dead one.
    if (points.size === 2) begin();
    else spread = 0;
  };

  const onWheel = (event: WheelEvent): void => {
    // A trackpad pinch, which the browser reports as a ctrl-wheel. A plain
    // wheel is left alone: it is how a page scrolls, and stealing it would
    // break the start page this overlay sits over.
    if (!event.ctrlKey) return;
    event.preventDefault();
    options.onScale(clampSceneScale(options.current() * Math.exp(-event.deltaY * WHEEL_STEP)));
  };

  target.addEventListener('pointerdown', onDown);
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', onUp);
  target.addEventListener('pointercancel', onUp);
  target.addEventListener('wheel', onWheel, { passive: false });

  return {
    get isPinching(): boolean {
      return points.size >= 2 || performance.now() - pinchedAt < PINCH_GRACE_MS;
    },
    dispose: () => {
      target.removeEventListener('pointerdown', onDown);
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      target.removeEventListener('wheel', onWheel);
      points.clear();
    },
  };
}
