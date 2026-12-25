import { afterEach, describe, expect, it } from 'vitest';
import { AnimalClip } from '@/animals/Animal';
import { parseCommand } from '@/commands/LocalCommandParser';
import { CommandAction } from '@/commands/Command';
import { CLIP_FOR_COMMAND, commandForClip } from '@/commands/animalCommands';
import { ANIMALS } from '@/config/animals';
import { MISSIONS } from '@/config/missions';
import { COMMAND_BUTTONS } from '@/ui/clipControls';
import { MissionEngine } from './MissionEngine';
import { readCompletedMissions, rememberMission, starsEarned } from './missionProgress';

const FINALE = 'finale';
const PRAISE = 'praise';

function play(completed: ReadonlySet<string> = new Set()) {
  const said: string[] = [];
  const log: string[] = [];
  const engine = new MissionEngine({
    missions: MISSIONS,
    completed,
    lines: { completed: PRAISE, finale: FINALE },
    say: (line) => said.push(line),
    onStarted: ({ id }) => log.push(`start ${id}`),
    onProgress: ({ id }, done) => log.push(`${id} ${done}`),
    onCompleted: ({ id }) => log.push(`done ${id}`),
  });
  /** Obeys whatever is being asked for, and lets the pause after it pass. */
  const obey = (): void => {
    const step = engine.current?.steps.find((entry) => entry.instruction === said.at(-1));
    engine.heard(step?.requiredAction as CommandAction);
    engine.tick(3);
  };
  return { engine, said, log, obey };
}

describe('playing the missions', () => {
  it('asks for one thing, waits for it, and only then asks for the next', () => {
    const { engine, said, log } = play();
    engine.start();
    const steps = MISSIONS[0]!.steps;
    expect(said).toEqual([steps[0]!.instruction]);

    expect(engine.heard(steps[0]!.requiredAction)).toBe(true);
    // The dog is doing it: let it be watched before asking for more.
    expect(said).toHaveLength(1);
    engine.tick(3);
    expect(said).toEqual([steps[0]!.instruction, steps[1]!.instruction]);
    expect(log).toEqual(['start obedient', 'obedient 1']);
  });

  it('lets another trick be play rather than a mistake', () => {
    const { engine, said, log } = play();
    engine.start();
    expect(engine.heard(CommandAction.Dance)).toBe(false);
    expect(said).toHaveLength(1);
    expect(log).toEqual(['start obedient']);
  });

  it('runs every mission through to the end', () => {
    const { engine, said, log, obey } = play();
    engine.start();
    for (let i = 0; i < 40 && !engine.finished; i++) obey();

    expect(log.filter((entry) => entry.startsWith('start'))).toEqual(
      MISSIONS.map(({ id }) => `start ${id}`),
    );
    expect(log.filter((entry) => entry.startsWith('done'))).toEqual(
      MISSIONS.map(({ id }) => `done ${id}`),
    );
    expect(said.filter((line) => line === PRAISE)).toHaveLength(MISSIONS.length);
    expect(said.at(-1)).toBe(FINALE);
  });

  it('carries on after the missions already finished, and replays when all are', () => {
    const later = play(new Set(['obedient']));
    later.engine.start();
    expect(later.log).toEqual(['start lively']);

    const again = play(new Set(MISSIONS.map(({ id }) => id)));
    again.engine.start();
    expect(again.log).toEqual(['start obedient']);
  });

  it('reminds twice, then stops talking but still accepts the answer', () => {
    const { engine, said } = play();
    engine.start();
    for (let i = 0; i < 100; i++) engine.tick(1);
    expect(said).toHaveLength(3);
    expect(engine.heard(MISSIONS[0]!.steps[0]!.requiredAction)).toBe(true);
  });
});

describe('the mission list', () => {
  const steps = MISSIONS.flatMap((mission) => mission.steps);

  it('asks for each thing in words the dog understands', () => {
    for (const { instruction, requiredAction } of steps) {
      expect(parseCommand(instruction.split(': ')[1] as string), instruction).toBe(requiredAction);
    }
  });

  it('asks for nothing that has no button', () => {
    // A mission waits for one particular order. If that order could only be
    // spoken, a refused microphone would end the mode.
    const buttons = new Set<string>(COMMAND_BUTTONS.map(({ action }) => action));
    const clips = ANIMALS.find(({ available }) => available)?.clips ?? {};
    for (const { requiredAction } of steps) {
      const clip = CLIP_FOR_COMMAND[requiredAction];
      const tappable = clip !== undefined && (clip === AnimalClip.Bark || clip in clips);
      expect(tappable || buttons.has(requiredAction), requiredAction).toBe(true);
      if (tappable) expect(commandForClip(clip)).toBe(requiredAction);
    }
  });
});

describe('the stars', () => {
  afterEach(() => localStorage.clear());

  it('are kept, and not earned twice for the same mission', () => {
    expect(starsEarned()).toBe(0);
    rememberMission('lively');
    rememberMission('lively');
    expect(starsEarned()).toBe(2);
    expect([...readCompletedMissions()]).toEqual(['lively']);
  });

  it('survive a stored value that makes no sense', () => {
    for (const junk of ['{', '7', '["gone"]']) {
      localStorage.setItem('ar-voice-animals:missions-done', junk);
      expect(starsEarned()).toBe(0);
    }
  });
});
