import { describe, expect, it } from 'vitest';
import { AnimalClip } from '@/animals/Animal';
import { ANIMALS } from '@/config/animals';
import { COMMAND_DEFINITIONS } from '@/config/commands';
import { CommandAction } from './Command';
import { COMMAND_BUTTONS } from '@/ui/clipControls';
import { CLIP_FOR_COMMAND, MOTION_FOR_COMMAND } from './animalCommands';

describe('what a spoken command makes the animal do', () => {
  it('gives every spoken command an answer, by clip or by motion', () => {
    // The failure this catches is silent and complete: a child says a word the
    // table knows, the parser recognises it, and the dog does nothing at all —
    // because nothing connected that action to anything. Adding a row to the
    // vocabulary without adding one here is a one-line way to produce it, and
    // it is exactly how «تعال» came to be the project's headline and its
    // longest-standing dead command.
    for (const definition of COMMAND_DEFINITIONS) {
      const answered =
        CLIP_FOR_COMMAND[definition.action] !== undefined ||
        MOTION_FOR_COMMAND[definition.action] !== undefined;
      expect(answered, `"${definition.phrases[0]}" is understood and then ignored`).toBe(true);
    }
  });

  it('answers each command one way only', () => {
    // A command in both tables would play a sitting-down animation while the
    // body walked across the table.
    for (const action of Object.keys(MOTION_FOR_COMMAND) as CommandAction[]) {
      expect(CLIP_FOR_COMMAND[action], `${action} is answered twice`).toBeUndefined();
    }
  });

  it('asks the dog for nothing its model cannot do', () => {
    // Every clip named for a command exists in the dog's own timeline, except
    // for the two listed reasons. This is the guard that would have caught
    // `Stand` pointing at a clip the dog has never had — which made «قوم» and
    // «انهض» do nothing at all for the whole life of the project.
    const dog = ANIMALS.find((animal) => animal.id === 'dog');
    for (const [action, clip] of Object.entries(CLIP_FOR_COMMAND)) {
      // Barking is a sound plus a generated jaw movement; `playClip` knows.
      // It is the only exemption left: «كل» pointed at a clip this timeline
      // has never had, and the command is gone rather than exempted.
      if (clip === AnimalClip.Bark) continue;
      expect(
        Object.hasOwn(dog?.clips ?? {}, clip as string),
        `${action} asks the dog for "${clip}", which it does not have`,
      ).toBe(true);
    }
  });

  it('gives the HUD buttons real actions that really do something', () => {
    // The buttons carry the action as a bare string, so the UI layer need not
    // import the command module. That is also how a button becomes a button
    // that does nothing: one typo, no compiler error, silence on the screen.
    const real = new Set<string>(Object.values(CommandAction));
    for (const entry of COMMAND_BUTTONS) {
      expect(real.has(entry.action), `"${entry.label}" asks for ${entry.action}`).toBe(true);
      const action = entry.action as CommandAction;
      const answered =
        CLIP_FOR_COMMAND[action] !== undefined || MOTION_FOR_COMMAND[action] !== undefined;
      expect(answered, `"${entry.label}" is a button for nothing`).toBe(true);
    }
  });

  it('asks for nothing in words that the dog cannot answer', () => {
    // **The guard the deletion of «كل» turns into a rule.** Every phrase in the
    // vocabulary has to reach something the dog can actually perform — a clip
    // its own timeline contains, a bark, or a generated movement. A word that
    // reaches nothing is answered with «لا أعرف هذه بعد», which is honest and
    // is still a child learning that the dog does not listen.
    const dog = ANIMALS.find((animal) => animal.id === 'dog');
    for (const definition of COMMAND_DEFINITIONS) {
      const clip = CLIP_FOR_COMMAND[definition.action];
      const performable =
        clip === AnimalClip.Bark ||
        (clip !== undefined && Object.hasOwn(dog?.clips ?? {}, clip as string)) ||
        MOTION_FOR_COMMAND[definition.action] !== undefined;
      expect(
        performable,
        `«${definition.phrases[0]}» asks for ${definition.action}, which this dog cannot do`,
      ).toBe(true);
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

    for (const action of [CommandAction.LieDown, CommandAction.Stop, CommandAction.RollOver]) {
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
