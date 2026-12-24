import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CommandAction } from '@/commands/Command';
import { COMMAND_DEFINITIONS } from '@/config/commands';
import { CLIP_FOR_COMMAND, MOTION_FOR_COMMAND } from '@/commands/animalCommands';

const GAME = readFileSync(join(process.cwd(), 'src/app/Game.ts'), 'utf8');
const ANSWER = GAME.slice(GAME.indexOf('private answerNoises'), GAME.indexOf('private busyWithATrick'));

describe('the noises a child makes at a dog', () => {
  it('binds each one to the trick it actually fits', () => {
    // **«التصفير يجعله ياتي , الفرقعة او التصفيق يجعله ينام، النفخ يجعله
    // يتدحرج».** Asked for in those words, so that is what these assert: a
    // whistle calls it over, either strike lays it down, a breath rolls it.
    expect(ANSWER).toMatch(/startedWhistling[\s\S]*?CommandAction\.Come/);
    expect(ANSWER).toMatch(/sound\.clap[\s\S]*?sound\.tongue[\s\S]*?CommandAction\.LieDown/);
    expect(ANSWER).toMatch(/startedBlowing[\s\S]*?CommandAction\.RollOver/);
  });

  it('has no half-second wait left in it', () => {
    // The wait existed only to tell one clap from two, and both strikes now
    // mean the same thing. Left in place it would hold the first clap back
    // for half a second to answer a question nobody is asking any more.
    expect(GAME, 'the clap counter is still imported').not.toContain('clapPairs');
    expect(GAME, 'a clap is still being held').not.toContain('this.claps');
    expect(GAME, 'the counting is still there').not.toContain('countClap');
  });

  it('still gets a noise back out of the whistle', () => {
    // A whistle that calls the dog over is only an answer if the arrival is
    // audible — otherwise a child whistles and watches a silent walk.
    const travel = GAME.slice(GAME.indexOf('private travelToChild'), GAME.indexOf('private startFetch'));
    expect(travel, 'arriving no longer barks').toContain('this.barkOnArrival = true');
  });

  it('leans the dog into the same breath that rolls it', () => {
    // `WindBuffet` is built on the dog's own model, and was only ever fed on
    // the letter path — which the animal branch returns before reaching. The
    // storm the child was promised went to the genie and never to the animal.
    const frame = GAME.slice(GAME.indexOf("if (this.content === 'animal') {"));
    expect(frame.slice(0, frame.indexOf('this.answerNoises'))).toContain(
      'this.windBuffet?.setWind(sound.blow)',
    );
  });

  it('can carry out all three, by voice as well', () => {
    // A noise goes through the same door as a spoken order, so each of the
    // three must be a thing the dog can be asked for at all — otherwise the
    // caption names a trick that never happens.
    for (const action of [
      CommandAction.Come,
      CommandAction.LieDown,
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
    // A whistle is held for a second or more, a breath for longer still, and a
    // clap carries across frames. Sixty orders a second is not a dog.
    // The held two go through `Onset`, which is tested on real ramps.
    expect(ANSWER).toContain('this.whistleOnset.started(sound.whistle)');
    expect(ANSWER).toContain('this.blowOnset.started(sound.blow)');
    expect(ANSWER).toContain('sound.clap && !this.wasClapping');
    expect(ANSWER).toContain('sound.tongue && !this.wasClicking');
    // Two thresholds for each of the two sustained noises, because one
    // threshold crossed four times on the way up is four orders.
    for (const noise of ['WHISTLE', 'BLOW']) {
      const on = Number(new RegExp(`const ${noise}_ON = ([\\d.]+);`).exec(GAME)?.[1]);
      const off = Number(new RegExp(`const ${noise}_OFF = ([\\d.]+);`).exec(GAME)?.[1]);
      expect(on, `${noise} has no upper threshold`).toBeGreaterThan(0);
      expect(off, `${noise} has no lower threshold`).toBeGreaterThan(0);
      expect(off, `${noise} would fire on the way up`).toBeLessThan(on);
    }
  });

  it('keeps the microphone the dog was given', () => {
    // The dog has no phases, so a release here is never followed by a start:
    // the device was opened, handed back at once, and every noise was lost.
    const open = GAME.slice(GAME.indexOf('private openMicrophone'));
    const body = open.slice(0, open.indexOf('\n  }\n'));
    expect(body).toContain("if (content !== 'animal') room.release();");
    expect(body.indexOf("if (content === 'animal') return;")).toBeLessThan(
      body.indexOf("bus.on('guide:phase'"),
    );
    expect(body).toContain("if (content === 'animal') return;");
  });

  it('does not take its own bark for a clap', () => {
    expect(ANSWER).toContain('this.cannotHearNoises()');
    expect(GAME).toContain('const speaking = this.animalTalking || this.barks.length > 0;');
    expect(GAME).toContain('this.ownVoice.masks(speaking, now)');
  });

  it('lets a trick finish before it starts another', () => {
    expect(ANSWER).toContain('this.busyWithATrick()');
    const busy = GAME.slice(GAME.indexOf('private busyWithATrick'));
    const body = busy.slice(0, busy.indexOf('\n  }'));
    expect(body).toContain('this.motion?.busy');
    expect(body).toContain('this.standingUpFor');
    expect(body).toMatch(/isLoopingClip\(held\)/);
    // A held pose is not a trick in progress, or a sleeping dog goes deaf.
    expect(body).toContain('this.animator?.holding === false');
    // The latches still move while it is busy, or the ignored noise fires the
    // instant the trick ends.
    const ignored = ANSWER.slice(ANSWER.indexOf('busyWithATrick()'));
    expect(ignored.slice(0, ignored.indexOf('return;'))).toContain('this.wasClapping = sound.clap');
  });

  it('hears the noises whichever engine hears the words', () => {
    // «لماذا تطلب تفعيل التعرف السحابي ؟ اجعل الكلب يستجيب للمؤثرات الموجودة
    // سواء بالتعرف السحابي او الكروم». Nothing may stand between the dog and
    // the microphone when his mode opens…
    const open = GAME.slice(GAME.indexOf('private openMicrophone'));
    const body = open.slice(0, open.indexOf('\n  }\n'));
    expect(body).toContain("content !== 'animal' &&");
    expect(body.match(/^ {6}return;$/gm) ?? []).toHaveLength(1);
    expect(body).toContain('turns.open()');
    // …and the words borrow it only while they are being heard.
    const ears = GAME.slice(GAME.indexOf('private startAnimalCommands'));
    expect(ears).toContain('this.turns?.wordsAreHeard(listening, performance.now());');
    expect(ears).toContain('if (this.obey(result.alternatives)) this.giveTheNoisesTheirTurn();');
    expect(GAME).toContain('this.turns?.hearsTheTone(now) === true');
    // And the genie does not talk over a child who has just pressed.
    expect(GAME).toContain('if (mustTakeTurns(this.animalEars) && this.animalEars?.isListening) return;');
  });
});
