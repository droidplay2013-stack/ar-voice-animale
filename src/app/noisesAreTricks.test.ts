import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CommandAction } from '@/commands/Command';
import { COMMAND_DEFINITIONS } from '@/config/commands';
import { CLIP_FOR_COMMAND, MOTION_FOR_COMMAND } from '@/commands/animalCommands';

const GAME = readFileSync(join(process.cwd(), 'src/app/Game.ts'), 'utf8');
const ANSWER = GAME.slice(GAME.indexOf('private answerNoises'), GAME.indexOf('private busyWithATrick'));

describe('the three noises a child makes at a dog', () => {
  it('binds each one to the trick it actually fits', () => {
    // **«اربطهم حسب تناسبهم مع الحركة».** A child calls a dog by whistling,
    // claps at something to make it jump, and snaps to get a trick out of it.
    expect(ANSWER).toMatch(/startedWhistling[\s\S]*?CommandAction\.Come/);
    expect(ANSWER).toMatch(/sound\.clap[\s\S]*?CommandAction\.Jump/);
    expect(ANSWER).toMatch(/sound\.snap[\s\S]*?CommandAction\.RollOver/);
  });

  it('makes the whistle bring it over barking, not just over', () => {
    // «اجعل التصفير يجعله يأتي وينبح». The bark is not a second step at the
    // whistle: it belongs to the journey, so a dog called by voice barks too.
    const come = ANSWER.slice(ANSWER.indexOf('if (startedWhistling)'));
    expect(come.slice(0, come.indexOf('return;'))).toContain('CommandAction.Come');

    const travel = GAME.slice(GAME.indexOf('private travelToChild'), GAME.indexOf('private startFetch'));
    expect(travel, 'arriving no longer barks').toContain('this.barkOnArrival = true');
  });

  it('can carry out all three, by voice as well', () => {
    // A noise goes through the same door as a spoken order, so each of the
    // three must be a thing the dog can be asked for at all — otherwise the
    // caption names a trick that never happens.
    for (const action of [CommandAction.Come, CommandAction.Jump, CommandAction.RollOver]) {
      const known = CLIP_FOR_COMMAND[action] !== undefined || MOTION_FOR_COMMAND[action] !== undefined;
      expect(known, `${action} is bound to a noise but the dog cannot do it`).toBe(true);
      const spoken = COMMAND_DEFINITIONS.find((entry) => entry.action === action);
      expect(spoken?.phrases.length, `${action} cannot be asked for out loud`).toBeGreaterThan(0);
      expect(spoken?.feedback, `${action} has no caption to show`).toBeTruthy();
    }
  });

  it('fires each noise once, at its start', () => {
    // A whistle is held for a second or more and a clap carries across frames.
    // Sixty orders a second is not a dog.
    expect(ANSWER).toContain('whistling && !this.wasWhistling');
    expect(ANSWER).toContain('sound.clap && !this.wasClapping');
    expect(ANSWER).toContain('sound.snap && !this.wasSnapping');
    // Two thresholds for the whistle, because one crossed four times on the
    // way up is four orders.
    expect(GAME).toMatch(/const WHISTLE_ON = ([\d.]+);/);
    const on = Number(/const WHISTLE_ON = ([\d.]+);/.exec(GAME)?.[1]);
    const off = Number(/const WHISTLE_OFF = ([\d.]+);/.exec(GAME)?.[1]);
    expect(off).toBeLessThan(on);
  });

  it('lets a trick finish before it starts another', () => {
    expect(ANSWER).toContain('this.busyWithATrick()');
    const busy = GAME.slice(GAME.indexOf('private busyWithATrick'));
    const body = busy.slice(0, busy.indexOf('\n  }'));
    expect(body).toContain('this.motion?.busy');
    expect(body).toContain('this.standingUpFor');
    expect(body).toMatch(/isLoopingClip\(held\)/);
    // The latches still move while it is busy, or the ignored noise fires the
    // instant the trick ends.
    const ignored = ANSWER.slice(ANSWER.indexOf('busyWithATrick()'));
    expect(ignored.slice(0, ignored.indexOf('return;'))).toContain('this.wasClapping = sound.clap');
  });

  it('takes the microphone in dog mode only when the server does the hearing', () => {
    // Android refuses to let `SpeechRecognition` and `getUserMedia` hold the
    // microphone together, and the dog's whole point is being spoken to. Two
    // `getUserMedia` streams are ordinary, and that is all Scribe is.
    const open = GAME.slice(GAME.indexOf('private openMicrophone'));
    const guard = open.slice(0, open.indexOf('const room ='));
    expect(guard).toContain("content === 'animal'");
    expect(guard).toContain('scribeIsReady()');
    // **And the gate is about the phone, not about noises.** A board hears the
    // room over a cable, so it has no device to contend for — gating it on the
    // speech engine would make choosing a board change the setting and nothing
    // else, which is the opposite of what the board is for.
    expect(guard).toContain('usesThePhoneMicrophone() && !scribeIsReady()');
    // And it is asked again once that answer is this mode's, not last mode's.
    const start = GAME.slice(GAME.indexOf('await chooseRecognition(this.context.logger);'));
    expect(start.slice(0, 400)).toContain('this.openMicrophone(content);');
  });
});
