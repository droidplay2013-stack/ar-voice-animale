import { describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { EnglishScreen } from './EnglishScreen';

/**
 * The quiz HUD's **heard line**: what the engine received, written down.
 *
 * It is tested because it is the only thing in the game that distinguishes
 * three faults that look identical from outside — nothing heard, the wrong
 * word heard, the right word heard and refused — and because it was asked for
 * after a regression that nothing on the screen would have revealed. A
 * diagnostic that can break quietly is not one.
 *
 * The screen touches nothing but `context.bus`, so this needs no renderer.
 */
function mount(): { root: HTMLElement; bus: EventBus<GameEvents>; screen: EnglishScreen } {
  const bus = new EventBus<GameEvents>();
  const screen = new EnglishScreen();
  const root = screen.mount({ bus } as unknown as GameContext);
  return { root, bus, screen };
}

const heardText = (root: HTMLElement): string => root.querySelector('.heard__text')?.textContent ?? '';
const heardLine = (root: HTMLElement): HTMLElement => root.querySelector('.heard') as HTMLElement;

describe('the quiz HUD says what it heard', () => {
  it('says nothing before anything has been said', () => {
    const { root } = mount();
    expect(heardLine(root).classList.contains('heard--visible')).toBe(false);
  });

  it('writes the words down as they arrive, and marks them unsettled', () => {
    const { root, bus } = mount();

    bus.emit('voice:partial', { transcript: 'جي', isFinal: false });
    expect(heardText(root)).toBe('جي');
    // Half a word, shown as half a word. A child watching their own speech
    // appear can see the game is listening before it answers.
    expect(heardLine(root).classList.contains('heard--live')).toBe(true);

    bus.emit('voice:partial', { transcript: 'جيم', isFinal: true });
    expect(heardText(root)).toBe('جيم');
    expect(heardLine(root).classList.contains('heard--live')).toBe(false);
  });

  it('keeps the words it could not read, rather than replacing them with an apology', () => {
    const { root, bus } = mount();
    bus.emit('voice:not-understood', { said: 'بدي مي' });

    // This is the whole point of the line. «لم أسمعك جيداً» says a failure
    // happened; «سمعتُ بدي مي» says which failure, and that one can be fixed.
    expect(heardText(root)).toBe('بدي مي');
    expect(heardLine(root).classList.contains('heard--refused')).toBe(true);
  });

  it('clears the refusal when the next question is asked', () => {
    const { root, bus } = mount();
    bus.emit('voice:not-understood', { said: 'بدي مي' });
    bus.emit('quiz:choices', { letters: ['ج', 'س', 'ق', 'ب'] });

    // What is on the screen belongs to the question being asked. A refusal
    // left over from the previous letter reads as a refusal of this one.
    expect(heardLine(root).classList.contains('heard--refused')).toBe(false);
  });

  it('survives a failure that carries no words', () => {
    const { root, bus } = mount();
    bus.emit('voice:partial', { transcript: 'جيم', isFinal: true });
    bus.emit('voice:not-understood', {});
    // Nothing to show is not nothing to do: the last words stay, which is
    // still more than the old chip left behind.
    expect(heardText(root)).toBe('جيم');
  });
});

/**
 * The row of letters already named.
 *
 * Tested for one property above all: **it cannot go down.** The mode keeps no
 * score on purpose, and the moment this row could shrink it would become one.
 */
const metLetters = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('.learned__letter')].map((node) => node.textContent ?? '');

describe('the row of letters already named', () => {
  it('is absent until the first letter is named', () => {
    const { root } = mount();
    expect(metLetters(root)).toEqual([]);
    expect(root.querySelector('.learned')?.classList.contains('learned--visible')).toBe(false);
  });

  it('lights the letter that was named', () => {
    const { root, bus } = mount();

    bus.emit('quiz:answered', { letter: 'ج' });
    bus.emit('guide:phase', { phase: 'correct' });

    expect(metLetters(root)).toEqual(['ج']);
    expect(root.querySelector('.learned')?.classList.contains('learned--visible')).toBe(true);
  });

  it('leaves a wrong answer out, and leaves the row untouched', () => {
    const { root, bus } = mount();

    bus.emit('quiz:answered', { letter: 'ج' });
    bus.emit('guide:phase', { phase: 'correct' });
    // A wrong press keeps the question standing: the quiz goes back to
    // `waiting`, never to `correct`. Nothing about the row may change.
    bus.emit('quiz:answered', { letter: 'س' });
    bus.emit('guide:phase', { phase: 'waiting' });

    expect(metLetters(root)).toEqual(['ج']);
  });

  it('counts the letter the child got right, not the one they tried first', () => {
    const { root, bus } = mount();

    bus.emit('quiz:answered', { letter: 'س' }); // wrong
    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('quiz:answered', { letter: 'ج' }); // then right
    bus.emit('guide:phase', { phase: 'correct' });

    expect(metLetters(root)).toEqual(['ج']);
  });

  it('writes a letter once however often it is asked', () => {
    const { root, bus } = mount();

    for (let i = 0; i < 3; i++) {
      bus.emit('quiz:answered', { letter: 'ج' });
      bus.emit('guide:phase', { phase: 'correct' });
    }

    expect(metLetters(root)).toEqual(['ج']);
  });

  it('keeps every letter named, in the order they were met', () => {
    const { root, bus } = mount();

    for (const letter of ['ج', 'س', 'ق']) {
      bus.emit('quiz:answered', { letter });
      bus.emit('guide:phase', { phase: 'correct' });
      // The phases a celebration actually runs through afterwards. None of
      // them may take a letter back off the row.
      bus.emit('guide:phase', { phase: 'word' });
      bus.emit('guide:phase', { phase: 'ready' });
      bus.emit('guide:phase', { phase: 'asking' });
    }

    expect(metLetters(root)).toEqual(['ج', 'س', 'ق']);
  });
});
