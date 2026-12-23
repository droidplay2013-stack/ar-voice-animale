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
    // **«اجعل الصفير يجعله ينبح . التصفيق مرة يجعله يجلس . التصفيق مرتين
    // يجعله يتدحرج».** A whistle asks for an answer and gets one at once; a
    // clap puts it down; two claps roll it over.
    expect(ANSWER).toMatch(/startedWhistling[\s\S]*?CommandAction\.Bark/);
    expect(ANSWER).toMatch(/sound\.clap[\s\S]*?this\.countClap\(\)/);
    // The snap keeps the roll it was given — it can be told from a clap in one
    // noise, so it needs no waiting, and the child was already told it rolls.
    expect(ANSWER).toMatch(/sound\.snap[\s\S]*?CommandAction\.RollOver/);

    const counting = GAME.slice(GAME.indexOf('private countClap'));
    const body = counting.slice(0, counting.indexOf('\n  }'));
    expect(body).toMatch(/single:[\s\S]*?CommandAction\.Sit/);
    expect(body).toMatch(/double:[\s\S]*?CommandAction\.RollOver/);
  });

  it('answers the whistle now rather than after a walk', () => {
    // It used to call the dog over, and arriving barks — but a bark that comes
    // after a walk is not an answer to a whistle. «تعال» is still a word, and
    // still walks it over, with its arrival bark intact.
    const answer = ANSWER.slice(ANSWER.indexOf('if (startedWhistling)'));
    expect(answer.slice(0, answer.indexOf('return;'))).toContain('CommandAction.Bark');

    const travel = GAME.slice(GAME.indexOf('private travelToChild'), GAME.indexOf('private startFetch'));
    expect(travel, 'arriving no longer barks').toContain('this.barkOnArrival = true');
  });

  it('cancels a waiting clap when the mode ends', () => {
    // A clap held back to see whether it was a pair outlives the session that
    // heard it unless the teardown says otherwise, and then the next dog sits
    // down for no reason anybody can see.
    const teardown = GAME.slice(GAME.indexOf('private teardown'));
    expect(teardown.slice(0, teardown.indexOf('\n  }'))).toContain('this.claps?.cancel()');
  });

  it('can carry out all three, by voice as well', () => {
    // A noise goes through the same door as a spoken order, so each of the
    // three must be a thing the dog can be asked for at all — otherwise the
    // caption names a trick that never happens.
    for (const action of [
      CommandAction.Bark,
      CommandAction.Sit,
      CommandAction.RollOver,
    ]) {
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
    expect(guard).toContain('if (!scribeIsReady()) return;');
    // And it is asked again once that answer is this mode's, not last mode's.
    const start = GAME.slice(GAME.indexOf('await chooseRecognition(this.context.logger);'));
    expect(start.slice(0, 400)).toContain('this.openMicrophone(content);');
  });
});
