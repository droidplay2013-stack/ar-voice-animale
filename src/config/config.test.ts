import { describe, expect, it } from 'vitest';
import { ANIMALS, DEFAULT_ANIMAL_ID, findAnimalIdByAlias, getAnimalDefinition } from './animals';
import { COMMAND_DEFINITIONS } from './commands';
import { GUIDE_LINES } from './guideLines';
import { ARABIC_LETTERS } from './arabic';
import { ENGLISH_LETTERS } from './english';
import { ALL_COMMAND_ACTIONS, isCommandAction } from '@/commands/Command';
import { AnimalClip } from '@/animals/Animal';

describe('animal config', () => {
  it('has unique ids', () => {
    const ids = ANIMALS.map((animal) => animal.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('resolves the default animal', () => {
    expect(getAnimalDefinition(DEFAULT_ANIMAL_ID)).toBeDefined();
  });

  it('keeps every model path under public/assets', () => {
    for (const animal of ANIMALS) {
      expect(animal.modelPath.startsWith('assets/')).toBe(true);
      expect(/\.(glb|gltf)$/.test(animal.modelPath)).toBe(true);
    }
  });

  it('gives every available animal a sane real-world height and an idle clip', () => {
    for (const animal of ANIMALS.filter((entry) => entry.available)) {
      expect(animal.heightMeters).toBeGreaterThan(0.05);
      expect(animal.heightMeters).toBeLessThan(4);
      // Without an idle clip an animal would freeze in bind pose on load.
      expect(animal.clips[AnimalClip.Idle]).toBeDefined();
    }
  });

  it('keeps every clip slice a forward, non-empty time range', () => {
    for (const animal of ANIMALS) {
      for (const [name, reference] of Object.entries(animal.clips)) {
        if (typeof reference === 'string') continue;
        expect(reference.from, `${animal.id}.${name}`).toBeGreaterThanOrEqual(0);
        expect(reference.to, `${animal.id}.${name}`).toBeGreaterThan(reference.from);
      }
    }
  });

  it('maps Arabic aliases back to an animal id', () => {
    expect(findAnimalIdByAlias('كلب')).toBe('dog');
    expect(findAnimalIdByAlias('قطة')).toBeUndefined();
  });
});

describe('command config', () => {
  it('declares each action at most once', () => {
    const actions = COMMAND_DEFINITIONS.map((definition) => definition.action);
    expect(new Set(actions).size).toBe(actions.length);
  });

  it('uses only known actions', () => {
    for (const definition of COMMAND_DEFINITIONS) {
      expect(isCommandAction(definition.action)).toBe(true);
    }
  });

  it('gives every definition at least one phrase and Arabic feedback', () => {
    for (const definition of COMMAND_DEFINITIONS) {
      expect(definition.phrases.length).toBeGreaterThan(0);
      expect(definition.feedback.trim()).not.toBe('');
    }
  });

  it('never maps the same phrase to two different actions', () => {
    const seen = new Map<string, string>();
    for (const definition of COMMAND_DEFINITIONS) {
      for (const phrase of definition.phrases) {
        expect(seen.has(phrase), `duplicate phrase "${phrase}"`).toBe(false);
        seen.set(phrase, definition.action);
      }
    }
  });

  it('gives every action words to ask for it with, and every phrase an action', () => {
    // This counted the actions and compared the number with 14, which had to
    // be edited on every change and therefore checked nothing. The property
    // that actually matters is that the two sides agree: an action with no
    // phrases can never be spoken, and a phrase for an action that no longer
    // exists is a word the game silently ignores.
    const spoken = new Set(COMMAND_DEFINITIONS.map((definition) => definition.action));
    const programmatic = new Set(ALL_COMMAND_ACTIONS);

    for (const action of spoken) {
      expect(programmatic.has(action), `${action} is asked for but does not exist`).toBe(true);
    }
    for (const action of programmatic) {
      // `MoveTo` and `Scale` are the two the game issues to itself — a tap on
      // a surface, a pinch — and nobody says them aloud.
      if (action === 'MOVE_TO' || action === 'SCALE') continue;
      expect(spoken.has(action), `${action} cannot be asked for out loud`).toBe(true);
    }
  });
});


describe('the pictures the letters teach', () => {
  it('gives every taught letter a picture of its own', () => {
    // Two letters sharing an emoji means one of them shows the child the wrong
    // thing, which in a mode whose entire claim is "this letter begins this
    // word" is the one error that matters. رمّان borrowed تفاحة's apple,
    // because Unicode has no pomegranate.
    for (const [name, letters] of [
      ['Arabic', ARABIC_LETTERS],
      ['English', ENGLISH_LETTERS],
    ] as const) {
      const seen = new Map<string, string>();
      for (const entry of letters) {
        const already = seen.get(entry.emoji);
        expect(
          already,
          `${name}: ${entry.word} and ${already} both show ${entry.emoji}`,
        ).toBeUndefined();
        seen.set(entry.emoji, entry.word);
      }
    }
  });

  it('starts every word with the letter it teaches', () => {
    for (const entry of ARABIC_LETTERS) {
      // أ also appears written as ا at the head of a word, which is the same
      // letter wearing its joining form.
      const starts = entry.word.startsWith(entry.letter) ||
        (entry.letter === 'أ' && entry.word.startsWith('ا'));
      expect(starts, `${entry.word} does not start with ${entry.letter}`).toBe(true);
    }
    for (const entry of ENGLISH_LETTERS) {
      expect(entry.word.toUpperCase().startsWith(entry.letter)).toBe(true);
    }
  });
});

/**
 * What the genie says the moment it has been understood.
 *
 * That one line is the only time the child hears the word they just said come
 * back to them, and it is the whole of what the mode teaches: say «نجمة» and
 * a star appears and the genie calls it a star. One of the three templates
 * spent it on the machinery — «شاهد الغبار» — and the child learned the name
 * of the dust.
 */
describe('every reply names what was asked for', () => {
  const banks = [
    GUIDE_LINES.letterReplies,
    GUIDE_LINES.shapeReplies,
    GUIDE_LINES.masculineShapeReplies,
  ];

  it('puts the name in every template, with none left to chance', () => {
    for (const bank of banks) {
      expect(bank.length).toBeGreaterThan(0);
      for (const line of bank) expect(line).toContain('{name}');
    }
  });

  it('keeps the dust out of them', () => {
    // Not a style note. A template without {name} is grammatical Arabic about
    // nothing, and it is picked at random, so it fails one time in three and
    // looks like the genie ignoring the child.
    for (const bank of banks) {
      for (const line of bank) expect(line).not.toContain('الغبار');
    }
  });
});
