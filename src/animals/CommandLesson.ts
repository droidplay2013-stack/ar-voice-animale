import type { CommandAction } from '@/commands/Command';

/**
 * Teaches a child to talk to the animal: one command at a time, and no second
 * one until the first has worked.
 *
 * **Why not simply list the words.** The mode used to open with three
 * sentences — "this is my dog", "talk to him", "try saying sit" — and then
 * fall silent for ever. A child who said nothing got nothing, a child whose
 * word was misheard got nothing, and neither of them was ever told a second
 * word. The dog understands thirteen commands and the child was told one.
 *
 * So this waits. It says one thing to try, and says it again if nothing
 * happens. When something does, it praises it and moves on to the next. After
 * the last one it stops talking entirely and leaves the child to play, which is
 * the point of the whole mode.
 *
 * **Any command counts.** A child told to say «اجلس» who says «تعال» instead
 * has not failed at anything — they have discovered the thing this lesson
 * exists to teach, and a tutor that insisted on its own running order would be
 * correcting a child for playing. Every recognised command advances the lesson.
 *
 * **It gives up.** Two unanswered promptings and it says where the buttons are
 * and stops: recognition fails for real — a quiet child, a noisy room, an
 * accent the engine will not take — and a guide that keeps asking for a word
 * the device cannot hear is the cruellest thing in the whole game.
 *
 * No timers of its own: `tick` is driven by the frame loop, which makes the
 * whole schedule testable without waiting for any of it.
 */

/** How long to wait for the child before prompting again, in seconds. */
const NUDGE_AFTER_SECONDS = 9;

/**
 * How many promptings before it stops asking.
 *
 * Two. The first covers a child who was not listening; a third would be a
 * guide repeating itself at a child who has already understood that nothing
 * they say is getting through.
 */
const MAX_NUDGES = 2;

/** The pause between praising one command and teaching the next, in seconds. */
const PRAISE_GAP_SECONDS = 1.4;

export interface LessonStep {
  /** The command this step is asking the child to try. */
  readonly action: CommandAction;
  /** What the guide says to ask for it — «جرّب أن تقول: اجلس». */
  readonly teach: string;
}

export interface LessonLines {
  /** Said once before the first step. */
  readonly opening: string;
  /**
   * Optional. Said when a command works, before the next step is taught.
   *
   * Left empty on purpose for the dog: the dog *barks* when it has done the
   * thing, the HUD already says «جلس!», and the child can see it sitting. A
   * guide congratulating a child on something they can watch happening is a
   * third voice in a conversation that had two.
   */
  readonly praise?: string;
  /** Said when nothing has happened for a while. */
  readonly nudge: string;
  /** Said when it stops asking, pointing at the buttons instead. */
  readonly giveUp: string;
  /** Said after the last step, after which it is silent. */
  readonly finale: string;
}

export interface LessonOptions {
  readonly steps: readonly LessonStep[];
  readonly lines: LessonLines;
  /** Says a line out loud and on screen. */
  readonly say: (line: string) => void;
}

type Phase = 'unstarted' | 'waiting' | 'pausing' | 'finished';

export class CommandLesson {
  private readonly steps: readonly LessonStep[];
  private readonly lines: LessonLines;
  private readonly say: (line: string) => void;

  private phase: Phase = 'unstarted';
  private index = 0;
  private waited = 0;
  private nudges = 0;
  /** Counts down the pause between a praise and the next thing to try. */
  private pause = 0;

  constructor(options: LessonOptions) {
    this.steps = options.steps;
    this.lines = options.lines;
    this.say = options.say;
  }

  get finished(): boolean {
    return this.phase === 'finished';
  }

  /** True while it is waiting for the child to say something. */
  get waiting(): boolean {
    return this.phase === 'waiting';
  }

  /** The command currently being asked for, for anyone who wants to show it. */
  get asking(): CommandAction | undefined {
    return this.phase === 'waiting' ? this.steps[this.index]?.action : undefined;
  }

  /** Opens the lesson: the greeting, and the first thing to try. */
  start(): void {
    if (this.phase !== 'unstarted') return;
    if (this.steps.length === 0) {
      this.phase = 'finished';
      return;
    }
    this.say(this.lines.opening);
    // The first thing to try follows the greeting after the same pause as
    // every later step, rather than being said over the top of it.
    this.phase = 'pausing';
    this.pause = PRAISE_GAP_SECONDS;
  }

  /**
   * A command the animal actually performed.
   *
   * Returns true if this moved the lesson on, so the caller can tell a reply
   * that belongs to the lesson from one that is just play.
   */
  heard(_action: CommandAction): boolean {
    if (this.phase !== 'waiting' && this.phase !== 'pausing') return false;

    this.index += 1;
    this.nudges = 0;
    this.waited = 0;

    if (this.index >= this.steps.length) {
      this.say(this.lines.finale);
      this.phase = 'finished';
      return true;
    }

    if (this.lines.praise) this.say(this.lines.praise);
    this.phase = 'pausing';
    this.pause = PRAISE_GAP_SECONDS;
    return true;
  }

  /**
   * Advances the schedule.
   *
   * Call it only while the room is quiet — the wait for a child must not run
   * down while the phone itself is the thing making noise, and the pause
   * before the next instruction is a pause *after* the praise, not during it.
   */
  tick(delta: number): void {
    if (delta <= 0) return;

    if (this.phase === 'pausing') {
      this.pause -= delta;
      if (this.pause > 0) return;
      this.teachCurrent();
      return;
    }

    if (this.phase !== 'waiting') return;

    this.waited += delta;
    if (this.waited < NUDGE_AFTER_SECONDS) return;

    this.waited = 0;
    this.nudges += 1;
    if (this.nudges > MAX_NUDGES) {
      this.say(this.lines.giveUp);
      this.phase = 'finished';
      return;
    }
    // The first prompting repeats the instruction, in case it was missed. The
    // second says the thing that is actually most likely to be wrong: that the
    // child is not speaking loudly enough, or not near enough.
    this.say(this.nudges === 1 ? (this.steps[this.index]?.teach ?? this.lines.nudge) : this.lines.nudge);
  }

  /** Stops the lesson wherever it is — leaving the mode, or another take-over. */
  cancel(): void {
    this.phase = 'finished';
  }

  private teachCurrent(): void {
    const step = this.steps[this.index];
    if (!step) {
      this.phase = 'finished';
      return;
    }
    this.say(step.teach);
    this.phase = 'waiting';
    this.waited = 0;
  }
}
