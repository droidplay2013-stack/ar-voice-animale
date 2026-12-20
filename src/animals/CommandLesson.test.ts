import { describe, expect, it } from 'vitest';
import { CommandAction } from '@/commands/Command';
import { CommandLesson, type LessonLines, type LessonStep } from './CommandLesson';

const LINES: LessonLines = {
  opening: 'opening',
  praise: 'praise',
  nudge: 'nudge',
  giveUp: 'give-up',
  finale: 'finale',
};

const STEPS: readonly LessonStep[] = [
  { action: CommandAction.LieDown, teach: 'teach-sit' },
  { action: CommandAction.Come, teach: 'teach-come' },
  { action: CommandAction.Jump, teach: 'teach-jump' },
];

function makeLesson(steps: readonly LessonStep[] = STEPS): {
  lesson: CommandLesson;
  said: string[];
} {
  const said: string[] = [];
  const lesson = new CommandLesson({ steps, lines: LINES, say: (line) => said.push(line) });
  return { lesson, said };
}

/** Frames at 60 Hz for `seconds` of them. */
function run(lesson: CommandLesson, seconds: number): void {
  const frames = Math.round(seconds * 60);
  for (let i = 0; i < frames; i++) lesson.tick(1 / 60);
}

describe('CommandLesson', () => {
  it('greets, then asks for the first command — not both at once', () => {
    const { lesson, said } = makeLesson();
    lesson.start();

    // The greeting alone. Saying the instruction in the same breath cancels the
    // greeting: `SpeechVoice.speak` replaces whatever is playing.
    expect(said).toEqual(['opening']);
    expect(lesson.waiting).toBe(false);

    run(lesson, 1.5);
    expect(said).toEqual(['opening', 'teach-sit']);
    expect(lesson.waiting).toBe(true);
    expect(lesson.asking).toBe(CommandAction.LieDown);
  });

  it('praises, pauses, and teaches the next one', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    run(lesson, 1.5);

    expect(lesson.heard(CommandAction.LieDown)).toBe(true);
    expect(said).toEqual(['opening', 'teach-sit', 'praise']);
    // Not in the same breath as the praise.
    expect(lesson.waiting).toBe(false);

    run(lesson, 1.5);
    expect(said).toEqual(['opening', 'teach-sit', 'praise', 'teach-come']);
    expect(lesson.asking).toBe(CommandAction.Come);
  });

  it('counts any command, because a child who plays has not failed', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    run(lesson, 1.5);

    // Told to say «اجلس», says «تعال» — which is the discovery the lesson
    // exists to produce. Correcting that would be correcting a child for
    // learning faster than the script.
    lesson.heard(CommandAction.Come);
    run(lesson, 1.5);

    expect(said).toEqual(['opening', 'teach-sit', 'praise', 'teach-come']);
  });

  it('goes quiet for good after the last one', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    run(lesson, 1.5);
    for (let step = 0; step < STEPS.length; step++) {
      lesson.heard(CommandAction.LieDown);
      run(lesson, 1.5);
    }

    expect(said.at(-1)).toBe('finale');
    expect(lesson.finished).toBe(true);

    // And nothing further, however long the child keeps playing: the mode is
    // the child and the dog, not a guide talking over them.
    const beforeIdling = said.length;
    run(lesson, 120);
    expect(said).toHaveLength(beforeIdling);
    expect(lesson.heard(CommandAction.Jump)).toBe(false);
  });

  it('asks again when nothing happens', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    run(lesson, 1.5);
    expect(said).toHaveLength(2);

    // Eight seconds of a child deciding what to do is not a failure.
    run(lesson, 8);
    expect(said).toHaveLength(2);

    // Nine is, so the instruction is repeated.
    run(lesson, 1.2);
    expect(said).toEqual(['opening', 'teach-sit', 'teach-sit']);
    expect(lesson.waiting).toBe(true);
  });

  it('stops asking after two promptings, and says where the buttons are', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    run(lesson, 1.5);

    run(lesson, 9.1); // first prompting: the instruction again
    run(lesson, 9.1); // second: the hint about speaking up
    expect(said).toEqual(['opening', 'teach-sit', 'teach-sit', 'nudge']);
    expect(lesson.finished).toBe(false);

    run(lesson, 9.1); // and then it stops
    expect(said.at(-1)).toBe('give-up');
    expect(lesson.finished).toBe(true);

    // A dog whose child could not be heard is still a dog with buttons.
    run(lesson, 60);
    expect(said.at(-1)).toBe('give-up');
  });

  it('forgets the promptings as soon as the child is heard', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    run(lesson, 1.5);
    run(lesson, 9.1); // one prompting
    expect(said).toHaveLength(3);

    lesson.heard(CommandAction.LieDown);
    run(lesson, 1.5);
    // Back to a full patience: a child who has spoken once is not one failed
    // attempt away from being given up on.
    run(lesson, 8);
    expect(said).toEqual(['opening', 'teach-sit', 'teach-sit', 'praise', 'teach-come']);
  });

  it('starts once, however many times it is asked to', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    lesson.start();
    run(lesson, 1.5);
    expect(said).toEqual(['opening', 'teach-sit']);
  });

  it('can be called off, and then says nothing at all', () => {
    const { lesson, said } = makeLesson();
    lesson.start();
    run(lesson, 1.5);
    lesson.cancel();

    run(lesson, 60);
    expect(said).toEqual(['opening', 'teach-sit']);
    expect(lesson.heard(CommandAction.LieDown)).toBe(false);
    expect(lesson.asking).toBeUndefined();
  });

  it('survives having nothing to teach', () => {
    const { lesson, said } = makeLesson([]);
    lesson.start();
    run(lesson, 30);
    expect(said).toEqual([]);
    expect(lesson.finished).toBe(true);
  });
});
