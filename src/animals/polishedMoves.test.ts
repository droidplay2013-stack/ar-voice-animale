import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANIMAL_LINES } from '@/config/animalLines';
import { VOICE_CLIPS } from '@/config/voiceClips';
import { clipKeys } from '@/audio/pronounce';
import { parseCommand } from '@/commands/LocalCommandParser';
import { POLISHED_CLIPS, POLISHED_MOVES, orderClipButtons } from './polishedMoves';

describe('the four moves the dog does well', () => {
  it('is four of them', () => {
    // الجلوس والوقوف والمصافحة والتدحرج. If this grows, every list below has
    // to grow with it, which is the point of the tests that follow.
    expect(POLISHED_MOVES).toHaveLength(4);
    expect(POLISHED_CLIPS).toEqual(['sit', 'stand', 'shake-paw', 'roll-over']);
  });

  it('can each be asked for out loud', () => {
    const silent = POLISHED_MOVES.filter(
      (move) => !clipKeys(move.teach).some((key) => key in VOICE_CLIPS),
    );

    // A taught move with no recording is a genie who falls silent on that step,
    // which looks exactly like a game that crashed. The dog's lines were baked
    // from bare text for the whole of this project's life precisely because
    // nothing checked.
    expect(silent.map((move) => move.teach)).toEqual([]);
  });

  it('names a word the dog will actually answer to', () => {
    // The genie says «قل له: صافحني» and the child says «صافحني». If the
    // matcher does not hold that word the child is being set up to fail by the
    // one voice they are meant to trust.
    for (const move of POLISHED_MOVES) {
      const asked = move.teach.split(':').pop()?.trim() ?? '';
      expect(asked.length).toBeGreaterThan(0);
      expect(parseCommand(asked)).toBe(move.action);
    }
  });

  it('is the same four the spoken menu lists', () => {
    // «جرب: اجلس، قف، صافحني، تدحرج» — a menu that names a move the lesson no
    // longer teaches, or misses one it does, is worse than no menu.
    const named = ANIMAL_LINES.fourMoves
      .split(':')[1]!
      .split('،')
      .map((word) => word.trim());

    expect(named).toHaveLength(POLISHED_MOVES.length);
    for (const [i, word] of named.entries()) {
      expect(parseCommand(word)).toBe(POLISHED_MOVES[i]!.action);
    }
  });

  it('is the same four the button bar puts first', () => {
    // The bar used to be whatever order the clips loaded in, so the two tricks
    // the dog does best could sit past «مشي» and «ركض» at the far end.
    const { polished, extras } = orderClipButtons([
      'walk',
      'roll-over',
      'run',
      'sit',
      'shake-paw',
      'stand',
    ]);

    expect(polished).toEqual(['sit', 'stand', 'shake-paw', 'roll-over']);
    expect(extras).toEqual(['walk', 'run']);
  });

  it('draws no button for a polished move the model did not ship', () => {
    // A button that animates nothing is worse than a missing one: the child
    // presses it, the dog ignores them, and nothing says which of the two is
    // broken.
    const { polished, extras } = orderClipButtons(['sit', 'walk']);

    expect(polished).toEqual(['sit']);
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
