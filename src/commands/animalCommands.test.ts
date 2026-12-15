import { describe, expect, it } from 'vitest';
import { AnimalClip } from '@/animals/Animal';
import { ANIMALS } from '@/config/animals';
import { COMMAND_DEFINITIONS } from '@/config/commands';
import { CommandAction } from './Command';
import { CLIP_FOR_COMMAND } from './animalCommands';

describe('what a spoken command makes the animal do', () => {
  it('gives every spoken command something to play', () => {
    // The failure this catches is silent and complete: a child says a word the
    // table knows, the parser recognises it, and the dog does nothing at all —
    // because nothing connected that action to an animation. Adding a row to
    // the vocabulary without adding one here is a one-line way to produce it.
    for (const definition of COMMAND_DEFINITIONS) {
      expect(
        CLIP_FOR_COMMAND[definition.action],
        `"${definition.phrases[0]}" is understood and then ignored`,
      ).toBeDefined();
    }
  });

  it('only ever asks for clips that exist', () => {
    const real = new Set(Object.values(AnimalClip));
    for (const clip of Object.values(CLIP_FOR_COMMAND)) {
      expect(real.has(clip), `${clip} is not a clip`).toBe(true);
    }
  });

  it('lets the dog do the three a child tries first', () => {
    // Sit, stop and roll over, which is the whole of what the project
    // originally promised: «يا كلب اجلس» and the dog sits.
    const dog = ANIMALS.find((animal) => animal.id === 'dog');
    expect(dog, 'there is no dog').toBeDefined();

    for (const action of [CommandAction.Sit, CommandAction.Stop, CommandAction.RollOver]) {
      const clip = CLIP_FOR_COMMAND[action];
      expect(clip, `${action} maps to nothing`).toBeDefined();
      expect(
        Object.hasOwn(dog?.clips ?? {}, clip as string),
        `the dog cannot ${action}`,
      ).toBe(true);
    }
  });

  it('does not promise barking as an animation', () => {
    // On this model barking is a sound and a generated jaw movement over
    // whatever pose is held, not a timeline clip — `playClip` special-cases
    // it, and a dog that stopped mid-sit to play a "bark animation" it does
    // not have would simply freeze.
    const dog = ANIMALS.find((animal) => animal.id === 'dog');
    expect(CLIP_FOR_COMMAND[CommandAction.Bark]).toBe(AnimalClip.Bark);
    expect(Object.hasOwn(dog?.clips ?? {}, AnimalClip.Bark)).toBe(false);
  });
});
