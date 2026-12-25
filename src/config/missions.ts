import { CommandAction } from '@/commands/Command';
import type { Mission } from '@/missions/Mission';
import { ANIMAL_LINES } from './animalLines';

/**
 * The missions, and what the genie says to ask for each order.
 *
 * Config, like every other line bank: the recorder reads these at build time.
 *
 * **Every action here has a button as well as a word.** A mission waits for one
 * particular order, so an order that could only be spoken would be a dead end
 * for a child whose microphone was refused. `MissionEngine.test.ts` holds that.
 *
 * The wording is that of the longer lesson the dog once taught, because those
 * sentences are already recorded. A new one has to be: `npm run bake:voice`.
 */
export const MISSIONS: readonly Mission[] = Object.freeze([
  {
    id: 'obedient',
    title: 'كلبي المطيع',
    reward: 1,
    steps: [
      { instruction: ANIMAL_LINES.example, requiredAction: CommandAction.Sit },
      { instruction: 'والآن قل له: صافحني', requiredAction: CommandAction.ShakePaw },
      { instruction: 'وأخيراً قل له: تدحرج', requiredAction: CommandAction.RollOver },
    ],
  },
  {
    id: 'lively',
    title: 'كلبي النشيط',
    reward: 2,
    steps: [
      { instruction: 'الآن قل له: تعال', requiredAction: CommandAction.Come },
      { instruction: 'والآن قل له: اقفز', requiredAction: CommandAction.Jump },
      { instruction: 'وأخيراً قل له: تدحرج', requiredAction: CommandAction.RollOver },
    ],
  },
  {
    id: 'clever',
    title: 'كلبي الذكي',
    reward: 3,
    steps: [
      { instruction: 'جرّب أن تقول له: نم', requiredAction: CommandAction.LieDown },
      // «قوم», never «قف»: that is this game's word for stop.
      { instruction: 'الآن قل له: قوم', requiredAction: CommandAction.Stand },
      { instruction: 'والآن قل له: اقفز', requiredAction: CommandAction.Jump },
      { instruction: 'والآن قل له: صافحني', requiredAction: CommandAction.ShakePaw },
    ],
  },
]);

export function getMission(id: string): Mission | undefined {
  return MISSIONS.find((mission) => mission.id === id);
}

/** Every instruction a mission speaks, for the recorder and the test of its bank. */
export function missionLines(): readonly string[] {
  return [
    ...new Set(MISSIONS.flatMap((mission) => mission.steps.map((step) => step.instruction))),
  ];
}
