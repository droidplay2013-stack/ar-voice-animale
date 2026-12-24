import {
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  type AnimationAction,
  type AnimationClip,
  type Object3D,
} from 'three';
import type { Disposable } from '@/core/Disposable';
import type { Logger } from '@/core/Logger';
import type { ClipRef } from '@/config/animals';
import { AnimalClip } from './Animal';

const DEFAULT_FADE_SECONDS = 0.3;

/**
 * How long leaving a held pose is allowed to take, in seconds.
 *
 * **A transition is not a performance.** The exit step travels the clip's own
 * timeline, which is what keeps it anatomically valid, and it used to travel it
 * at the speed the animator drew — so a dog asked to roll over while sitting
 * spent the measured 8.40 s of the roll-over window playing it backwards before
 * the new move began. From the child's side that is the mode doing nothing,
 * then doing everything at once: «احيانا تتاخر الحركات وتتفعل مرة واحدة».
 *
 * Nobody is watching a dog stand up; they are waiting for what it does next.
 * So the path is kept and the clock is not: whatever the exit's length, it is
 * played in this long. Never slower than drawn — a short exit stays at 1×
 * rather than being dragged out to fill the budget.
 */
const EXIT_SECONDS = 0.4;

export interface PlayOptions {
  readonly loop?: boolean;
  readonly fadeSeconds?: number;
  /**
   * Go straight to the clip, without leaving the held pose first.
   *
   * The exit is the held pose played backwards, at the speed it was animated.
   * That is right when the pose is a short one the dog has to come out of —
   * sitting takes 0.36 s — and wrong when it is a whole trick: rewinding the
   * roll-over takes 8.4 seconds, during which the dog is visibly undoing it and
   * answering nothing. Reported as «تعال لا تستجيب بعد استخدام حركات
   * اخرى».
   *
   * Tricks that end on the dog's feet need no exit at all. Use this for those.
   */
  readonly skipExit?: boolean;
}

interface TimeWindow {
  readonly from: number;
  readonly to: number;
  readonly exitTo?: number;
}

/**
 * The speed that plays `length` seconds of timeline inside `EXIT_SECONDS`.
 *
 * Never below 1: an exit shorter than the budget is already quick, and slowing
 * it to fill the time would be the same fault in the other direction.
 */
function hurry(length: number): number {
  if (!Number.isFinite(length) || length <= 0) return 1;
  return Math.max(1, length / EXIT_SECONDS);
}

/**
 * One leg of playback along the timeline. A gesture usually takes two: first
 * leave the pose currently held, then perform the new clip.
 */
interface Step {
  readonly clip: AnimalClip | undefined;
  readonly from: number;
  readonly to: number;
  readonly loop: boolean;
  readonly reverse: boolean;
  /** Multiplier on the artist's own speed. 1 for a performance; see `EXIT_SECONDS`. */
  readonly speed: number;
}

/**
 * Turns the logical clip names the game speaks (`AnimalClip.LieDown`) into actual
 * three.js playback.
 *
 * Two model conventions are supported, decided entirely by `config/animals.ts`:
 *
 *  1. **Named clips** — the model ships `Walk`, `Idle`, … separately. Each gets
 *     its own action and clips cross-fade into each other.
 *
 *  2. **One long timeline** — several actions concatenated into a single clip,
 *     which is the usual shape of a Sketchfab download. The config gives a
 *     second range per logical clip.
 *
 * For case 2 the timeline is **not** cut into sub-clips. Cutting looks like the
 * obvious solution (`AnimationUtils.subclip`) but silently destroys the model:
 * exporters write a single keyframe for every bone that does not move, so a
 * slice of the timeline contains no keys at all for most bones — in this dog,
 * 108 of 180 tracks — and each of those bones snaps back to its bind pose. On
 * screen that is a dog with its legs splayed sideways.
 *
 * Instead one action plays the complete clip and playback is confined to the
 * requested window, so every bone always has its full track data.
 */
export class AnimalAnimator implements Disposable {
  private readonly mixer: AnimationMixer;
  private readonly logger: Logger;

  /** Clip order as declared in config, so the UI lists them predictably. */
  private readonly order: AnimalClip[] = [];

  // Convention 1: one action per named clip.
  private readonly actions = new Map<AnimalClip, AnimationAction>();
  private current: AnimationAction | undefined;

  // Convention 2: one action over the whole timeline, played inside a window.
  private readonly windows = new Map<AnimalClip, TimeWindow>();
  private timelineClip: AnimationClip | undefined;
  private timelineAction: AnimationAction | undefined;
  /** Remaining steps; index 0 is the one playing. */
  private steps: Step[] = [];

  private currentClip: AnimalClip | undefined;

  constructor(
    root: Object3D,
    sourceClips: readonly AnimationClip[],
    clipMap: Partial<Record<AnimalClip, ClipRef>>,
    logger: Logger,
  ) {
    this.logger = logger.child('AnimalAnimator');
    this.mixer = new AnimationMixer(root);

    for (const [name, reference] of Object.entries(clipMap) as [AnimalClip, ClipRef][]) {
      const source = this.findSource(name, reference, sourceClips);
      if (!source) continue;

      if (typeof reference === 'string') {
        this.actions.set(name, this.mixer.clipAction(source));
      } else {
        if (reference.to <= reference.from) {
          this.logger.warn(`window for "${name}" is empty (${reference.from}-${reference.to}s)`);
          continue;
        }
        this.timelineClip ??= source;
        this.windows.set(name, {
          from: reference.from,
          to: reference.to,
          ...(reference.exitTo !== undefined ? { exitTo: reference.exitTo } : {}),
        });
      }
      this.order.push(name);
    }

    this.logger.info('clips ready', { available: this.order, timeline: this.timelineDuration });
  }

  get available(): AnimalClip[] {
    return [...this.order];
  }

  get playing(): AnimalClip | undefined {
    return this.currentClip;
  }

  /** Length of the untrimmed source timeline, or 0 when the model ships named clips. */
  get timelineDuration(): number {
    return this.timelineClip?.duration ?? 0;
  }

  /** Current position within that timeline. Used by the inspection HUD and tests. */
  get timelinePosition(): number {
    return this.timelineAction?.time ?? 0;
  }

  supports(clip: AnimalClip): boolean {
    return this.actions.has(clip) || this.windows.has(clip);
  }

  /** True while an exit transition is running before the requested clip starts. */
  get transitioning(): boolean {
    return this.steps.length > 1;
  }

  /** True once a one-shot clip has finished and only its last pose is held. */
  get holding(): boolean {
    const action = this.steps.length > 0 ? this.timelineAction : this.current;
    return action?.paused === true;
  }

  /** Starts `clip`. Unknown clips are reported, never a crash. */
  play(clip: AnimalClip, options: PlayOptions = {}): boolean {
    const loop = options.loop ?? true;

    const window = this.windows.get(clip);
    if (window) {
      this.playWindow(clip, window, loop, options.skipExit ?? false);
      return true;
    }

    const next = this.actions.get(clip);
    if (!next) {
      this.logger.warn(`clip "${clip}" is not available on this model`);
      return false;
    }
    if (next === this.current) return true;

    this.stopTimeline();

    const fade = options.fadeSeconds ?? DEFAULT_FADE_SECONDS;
    next.reset();
    next.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1);
    // A one-shot action must hold its last pose instead of snapping to bind pose.
    next.clampWhenFinished = !loop;
    next.fadeIn(fade).play();
    this.current?.fadeOut(fade);

    this.current = next;
    this.currentClip = clip;
    return true;
  }

  update(delta: number): void {
    this.mixer.update(delta);

    // Confine timeline playback to the active step, and chain to the next one.
    const step = this.steps[0];
    const action = this.timelineAction;
    if (!step || !action || action.paused) return;

    const finished = step.reverse ? action.time <= step.from : action.time >= step.to;
    if (!finished) return;

    if (this.steps.length > 1) {
      this.steps.shift();
      this.startStep(this.steps[0] as Step);
      return;
    }

    if (step.loop) {
      action.time = step.from;
      return;
    }

    // One-shot: park on the final pose so the dog stays as it was told to be.
    action.time = step.reverse ? step.from : step.to;
    action.paused = true;
  }

  /**
   * Jumps to an absolute time in the source timeline and holds there.
   *
   * Slicing a downloaded model is guesswork until somebody watches it, so the
   * preview HUD exposes a slider over the whole timeline: the real boundaries
   * are read off it and written into `config/animals.ts`.
   */
  scrub(seconds: number): void {
    if (!this.timelineClip) return;

    this.current?.stop();
    this.current = undefined;
    this.currentClip = undefined;
    this.steps = [];

    const action = this.ensureTimelineAction();
    action.paused = true;
    action.timeScale = 1;
    action.time = Math.min(Math.max(seconds, 0), this.timelineClip.duration);
    // Zero-delta update pushes the paused pose into the skeleton.
    this.mixer.update(0);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot() as Object3D);
    this.actions.clear();
    this.windows.clear();
    this.current = undefined;
    this.currentClip = undefined;
    this.timelineAction = undefined;
    this.steps = [];
  }

  /**
   * Queues the move: leave whatever pose is being held, then perform `clip`.
   *
   * Cross-fading is deliberately not used here — blending a seated skeleton with
   * a standing one produces a broken in-between pose. The transition instead
   * travels along the timeline itself, which is always anatomically valid
   * because the artist animated it.
   */
  private playWindow(clip: AnimalClip, window: TimeWindow, loop: boolean, skipExit: boolean): void {
    this.current?.stop();
    this.current = undefined;

    const exit = skipExit ? undefined : this.buildExitStep(clip);
    const main: Step = { clip, from: window.from, to: window.to, loop, reverse: false, speed: 1 };

    this.steps = exit ? [exit, main] : [main];
    this.currentClip = clip;
    this.startStep(this.steps[0] as Step);
  }

  /**
   * How to get out of the pose currently held:
   *  - forward through the animated exit (`exitTo`) when the model has one,
   *  - otherwise rewind the clip, which is the general fallback.
   *
   * Looping states (idle, walk) need no exit — they are already neutral.
   */
  private buildExitStep(next: AnimalClip): Step | undefined {
    const current = this.currentClip;
    const active = this.steps[0];
    if (!current || current === next || !active || active.loop) return undefined;

    const window = this.windows.get(current);
    if (!window) return undefined;

    const now = this.timelinePosition;
    if (window.exitTo !== undefined && window.exitTo > now) {
      return {
        clip: undefined,
        from: now,
        to: window.exitTo,
        loop: false,
        reverse: false,
        speed: hurry(window.exitTo - now),
      };
    }
    if (now > window.from) {
      return {
        clip: undefined,
        from: window.from,
        to: now,
        loop: false,
        reverse: true,
        speed: hurry(now - window.from),
      };
    }
    return undefined;
  }

  private startStep(step: Step): void {
    const action = this.ensureTimelineAction();
    action.paused = false;
    action.timeScale = step.reverse ? -step.speed : step.speed;
    action.time = step.reverse ? step.to : step.from;
  }

  private ensureTimelineAction(): AnimationAction {
    if (!this.timelineAction) {
      const action = this.mixer.clipAction(this.timelineClip as AnimationClip);
      // Looping is managed by `update()`, not by the action itself.
      action.setLoop(LoopRepeat, Infinity);
      action.clampWhenFinished = true;
      action.play();
      this.timelineAction = action;
    }
    return this.timelineAction;
  }

  private stopTimeline(): void {
    this.timelineAction?.stop();
    this.timelineAction = undefined;
    this.steps = [];
  }

  private findSource(
    name: AnimalClip,
    reference: ClipRef,
    sourceClips: readonly AnimationClip[],
  ): AnimationClip | undefined {
    const sourceName = typeof reference === 'string' ? reference : reference.clip;
    const source =
      sourceClips.find((clip) => clip.name === sourceName) ??
      // Exporters often prefix clip names with the armature ("Armature|Walk").
      sourceClips.find((clip) => clip.name.endsWith(`|${sourceName}`));

    if (!source) {
      this.logger.warn(`source clip "${sourceName}" for "${name}" not found in model`);
    }
    return source;
  }
}
