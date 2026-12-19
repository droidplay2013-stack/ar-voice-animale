import { describe, expect, it } from 'vitest';
import { ANIMAL_LINES } from '@/config/animalLines';
import { POLISHED_MOVES } from './polishedMoves';
import { IntroShow, type IntroLine } from '@/fx/IntroShow';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { CommandLesson } from './CommandLesson';
import { letterChoices } from './letterChoices';
import { introPraiseLines } from '@/config/introLines';

/**
 * Meeting the dog: the genie's question, then the lesson — in that order.
 *
 * Both halves used to run at once. `playIntro` was called when the scene was
 * placed and `beginAnimalLesson` in the same instant, so the introduction and
 * the lesson talked over each other and **both taught «اجلس»** — a child heard
 * two voices ask two things and the dog was already there, which is the one
 * thing the question is meant to come before.
 *
 * The real objects on both sides are used here. What is mirrored is `Game`'s
 * glue between them — the handoff itself — because the real one needs WebGL and
 * a live AR session. So this proves the two halves compose in this order; it
 * cannot prove `Game` wires them this way. Keep the two in step by hand.
 */
function meet(): {
  show: IntroShow;
  lines: string[];
  advance: (seconds: number) => void;
  asked: string[];
  lesson: CommandLesson;
} {
  const lines: string[] = [];
  const asked: string[] = [];
  const say = (line: string): void => void lines.push(line);

  const lesson = new CommandLesson({
    // The real four, not a fixture pair: a lesson built here that teaches a
    // move the game no longer does proves the halves compose and nothing else.
    steps: POLISHED_MOVES.map((move) => ({ action: move.action, teach: move.teach })),
    lines: {
      opening: ANIMAL_LINES.playWith,
      nudge: ANIMAL_LINES.invite,
      giveUp: ANIMAL_LINES.useButtons,
      finale: ANIMAL_LINES.invite,
    },
    say,
  });

  const show = new IntroShow(Logger.create(LogLevel.Silent, new MemorySink()), {
    guideSparkles: 16,
    dustCount: 64,
    onLine: (line: IntroLine) => void lines.push(line.text),
  });

  let started = false;
  show.play({
    letter: 'ك',
    word: 'كلب',
    onAsked: (letter) => void asked.push(letter),
    onFinished: () => {
      // Exactly `Game`'s guard: the lesson opens once, when the show is done.
      if (started) return;
      started = true;
      lesson.start();
    },
  });

  const advance = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      show.update(1 / 60);
      lesson.tick(1 / 60);
    }
  };

  return { show, lines, advance, asked, lesson };
}

describe('meeting the dog', () => {
  it('says nothing about commands while the letter is still the question', () => {
    const { show, lines, advance, asked, lesson } = meet();

    advance(20);

    // Twenty seconds of the child thinking, and the lesson has not spoken.
    expect(asked).toEqual(['ك']);
    expect(lines.join(' ')).not.toContain(ANIMAL_LINES.playWith);
    expect(lines.join(' ')).not.toContain(ANIMAL_LINES.example);
    expect(lesson.asking).toBeUndefined();
    show.dispose();
  });

  it('hands over to the lesson once the letter is answered', () => {
    const { show, lines, advance } = meet();
    advance(20);

    show.answer();
    advance(14);

    // The celebration, then the handover — the lesson's opening after it, not
    // over it.
    const order = lines.join(' | ');
    const link = introPraiseLines('كاف', 'كلب')[1] as string;
    expect(order).toContain(link);
    expect(order).toContain(ANIMAL_LINES.playWith);
    expect(order.indexOf(link)).toBeLessThan(order.indexOf(ANIMAL_LINES.playWith));
    show.dispose();
  });

  it('teaches the first command only after its own greeting', () => {
    const { show, lines, advance } = meet();
    advance(20);
    show.answer();
    advance(14);

    const order = lines.join(' | ');
    expect(order).toContain(ANIMAL_LINES.example);
    expect(order.indexOf(ANIMAL_LINES.playWith)).toBeLessThan(order.indexOf(ANIMAL_LINES.example));
    show.dispose();
  });

  it('offers the letter it is about to teach, so the tiles can answer it', () => {
    // The row and the question come from the same letter. If they ever came
    // from two, the tiles would be a question with no right answer.
    const { show, asked, advance } = meet();
    advance(20);

    expect(letterChoices(asked[0] as string)).toContain('ك');
    show.dispose();
  });
});
