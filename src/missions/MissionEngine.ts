import type { CommandAction } from '@/commands/Command';
import type { Mission } from './Mission';

/**
 * Runs the missions, one order at a time.
 *
 * It is told only about orders the animal **carried out**, so nothing is ticked
 * off by a word that was heard and could not be done.
 *
 * **There is no failing.** An order other than the one asked for is a child
 * playing with a dog: the dog does it and the mission goes on waiting. And it
 * stops asking after a couple of reminders without giving up — the step is on
 * the screen, and the child may come back to it whenever they like.
 *
 * No timers of its own. Like `CommandLesson`, it is ticked by the frame loop
 * and only while the phone is quiet.
 */

/** How long to wait for the child before saying the instruction again. */
const REMIND_AFTER_SECONDS = 10;
const MAX_REMINDERS = 2;

/** Long enough to watch the dog do the thing before being asked for the next. */
const NEXT_STEP_SECONDS = 2.5;

export interface MissionEngineOptions {
  readonly missions: readonly Mission[];
  /** Missions already finished on this phone; play resumes after them. */
  readonly completed: ReadonlySet<string>;
  readonly lines: { readonly completed: string; readonly finale: string };
  readonly say: (line: string) => void;
  readonly onStarted: (mission: Mission) => void;
  readonly onProgress: (mission: Mission, completed: number) => void;
  readonly onCompleted: (mission: Mission) => void;
}

type Phase = 'unstarted' | 'waiting' | 'pausing' | 'finished';

export class MissionEngine {
  private phase: Phase = 'unstarted';
  /** Missions still to play this session, the current one first. */
  private queue: Mission[] = [];
  /** The mission last opened, so the next in the queue is known to be new. */
  private announced: Mission | undefined;
  private step = 0;
  private pause = 0;
  private waited = 0;
  private reminders = 0;

  constructor(private readonly options: MissionEngineOptions) {}

  get current(): Mission | undefined {
    return this.queue[0];
  }

  get finished(): boolean {
    return this.phase === 'finished';
  }

  start(): void {
    if (this.phase !== 'unstarted') return;
    const { missions, completed } = this.options;
    const left = missions.filter((mission) => !completed.has(mission.id));
    // Everything done already means playing them again, not an empty mode.
    this.queue = left.length > 0 ? left : [...missions];
    this.open();
  }

  /** An order the animal carried out. Returns true if it was the one asked for. */
  heard(action: CommandAction): boolean {
    const mission = this.current;
    if (this.phase !== 'waiting' || !mission) return false;
    if (mission.steps[this.step]?.requiredAction !== action) return false;

    this.step += 1;
    this.options.onProgress(mission, this.step);
    this.phase = 'pausing';
    this.pause = NEXT_STEP_SECONDS;

    if (this.step >= mission.steps.length) {
      this.queue.shift();
      this.options.onCompleted(mission);
      this.options.say(this.options.lines.completed);
    }
    return true;
  }

  tick(delta: number): void {
    if (this.phase === 'pausing') {
      this.pause -= delta;
      if (this.pause > 0) return;
      const mission = this.current;
      if (!mission) {
        this.phase = 'finished';
        this.options.say(this.options.lines.finale);
      } else if (mission !== this.announced) {
        this.open();
      } else {
        this.ask();
      }
      return;
    }

    if (this.phase !== 'waiting' || this.reminders >= MAX_REMINDERS) return;
    this.waited += delta;
    if (this.waited < REMIND_AFTER_SECONDS) return;
    this.reminders += 1;
    this.waited = 0;
    this.sayInstruction();
  }

  cancel(): void {
    this.phase = 'finished';
  }

  private open(): void {
    const mission = this.current;
    if (!mission) {
      this.phase = 'finished';
      return;
    }
    this.announced = mission;
    this.step = 0;
    this.options.onStarted(mission);
    this.ask();
  }

  private ask(): void {
    this.phase = 'waiting';
    this.waited = 0;
    this.reminders = 0;
    this.sayInstruction();
  }

  private sayInstruction(): void {
    const line = this.current?.steps[this.step]?.instruction;
    if (line) this.options.say(line);
  }
}
