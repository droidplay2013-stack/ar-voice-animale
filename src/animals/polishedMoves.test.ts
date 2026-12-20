import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANIMAL_LINES } from '@/config/animalLines';
import { VOICE_CLIPS } from '@/config/voiceClips';
import { clipKeys } from '@/audio/pronounce';
import { parseCommand } from '@/commands/LocalCommandParser';
import { COMMAND_DEFINITIONS } from '@/config/commands';
import { CommandAction } from '@/commands/Command';
import { POLISHED_CLIPS, POLISHED_MOVES, orderClipButtons } from './polishedMoves';

describe('the four moves the dog does well', () => {
  it('is four of them', () => {
    // الجلوس والوقوف والمصافحة والتدحرج. If this grows, every list below has
    // to grow with it, which is the point of the tests that follow.
    expect(POLISHED_MOVES).toHaveLength(4);
    expect(POLISHED_CLIPS).toEqual(['lie-down', 'stand', 'shake-paw', 'roll-over']);
  });

  it('can each be asked for out loud', () => {
    // The buttons are not the only way to ask: a child who presses «صافحني»
    // and then tries saying it must be understood, or the bar has taught them
    // a word the game does not hold.
    const unspeakable = POLISHED_MOVES.filter(
      (move) => !COMMAND_DEFINITIONS.some((entry) => entry.action === move.action && entry.phrases.length > 0),
    );

    expect(unspeakable.map((move) => move.action)).toEqual([]);
  });

  it('names a word the dog will actually answer to', () => {
    // The genie says «جرّب أن تقول له: نم» and the child says «نم». The
    // first draft of the standing prompt said «قف», which parses to `Stop` —
    // the genie would have taught a child the word that halts the dog. The
    // lesson is one prompt now, so this holds the one that is still spoken.
    const asked = ANIMAL_LINES.example.split(':').pop()?.trim() ?? '';

    expect(asked).toBe('نم');
    expect(parseCommand(asked)).toBe(CommandAction.LieDown);
  });

  it('has a recording for the one line the lesson speaks', () => {
    // A taught move with no recording is a genie who falls silent on that step,
    // which looks exactly like a game that crashed. The dog's lines were baked
    // from bare text for the whole of this project's life precisely because
    // nothing checked.
    expect(clipKeys(ANIMAL_LINES.example).some((key) => key in VOICE_CLIPS)).toBe(true);
  });

  it('is the same four the button bar puts first', () => {
    // The bar used to be whatever order the clips loaded in, so the two tricks
    // the dog does best could sit past «مشي» and «ركض» at the far end.
    const { polished, extras } = orderClipButtons([
      'walk',
      'roll-over',
      'run',
      'lie-down',
      'shake-paw',
      'stand',
    ]);

    expect(polished).toEqual(['lie-down', 'stand', 'shake-paw', 'roll-over']);
    expect(extras).toEqual(['walk', 'run']);
  });

  it('draws no button for a polished move the model did not ship', () => {
    // A button that animates nothing is worse than a missing one: the child
    // presses it, the dog ignores them, and nothing says which of the two is
    // broken.
    const { polished, extras } = orderClipButtons(['lie-down', 'walk']);

    expect(polished).toEqual(['lie-down']);
    expect(extras).toEqual(['walk']);
  });

  it('keeps the screen wired to it', () => {
    const screen = readFileSync(
      join(process.cwd(), 'src', 'ui', 'screens', 'ARScreen.ts'),
      'utf8',
    );

    // The order above is only worth testing while the screen still asks for
    // it. This is the one thing a behaviour test cannot see.
    expect(screen).toMatch(/const \{ polished, extras \} = orderClipButtons\(actions\);/);
  });
});
