import { describe, expect, it, vi } from 'vitest';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { BoardRoomSense } from './BoardRoomSense';
import type { BoardRefusal, BoardTransport } from './BoardTransport';
import { FakeTransport } from './FakeTransport';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** A transport whose lines the test writes by hand. */
class Hand implements BoardTransport {
  readonly label = 'by hand';
  refusal: BoardRefusal;
  private sink: ((line: string) => void) | undefined;
  closed = false;

  constructor(private readonly opens = true) {}

  open(onLine: (line: string) => void): Promise<boolean> {
    this.sink = onLine;
    return Promise.resolve(this.opens);
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }

  say(line: string): void {
    this.sink?.(line);
  }
}

describe('a microphone on a board', () => {
  it('turns the board’s lines into what the room sounds like', async () => {
    const hand = new Hand();
    const sense = new BoardRoomSense(silentLogger(), hand);
    expect(await sense.start()).toBe(true);
    expect(sense.isOpen).toBe(true);

    // A quiet room, then a clap: brief, loud, not bright.
    for (let i = 0; i < 20; i += 1) hand.say('R 8 3 14');
    hand.say('R 150 18 900');
    // The verdict comes once the strike is over, four windows later: a hit is
    // recognised by having finished. See `TAIL_WINDOWS`.
    let clap = false;
    for (let i = 0; i < 4; i += 1) {
      hand.say('R 8 3 14');
      clap = clap || sense.read().clap;
    }
    expect(clap).toBe(true);
    sense.dispose();
  });

  it('keeps a clap until somebody asks, and hands it over once', async () => {
    // The board says «clap» in one line of fifty a second and the bench looks
    // eight times a second. Read off the latest line, five claps in six were
    // understood and never lit the lamp — «التصفيق والفرقعة تميزها ضعيف».
    const hand = new Hand();
    const sense = new BoardRoomSense(silentLogger(), hand);
    await sense.start();
    for (let i = 0; i < 20; i += 1) hand.say('R 8 3 14');
    hand.say('R 150 18 900 60');
    for (let i = 0; i < 9; i += 1) hand.say('R 8 3 14');

    expect(sense.read().clap).toBe(true);
    expect(sense.read().clap).toBe(false);
    sense.dispose();
  });

  it('goes silent when the board stops, rather than holding its last word', async () => {
    // A cable pulled mid-whistle. Holding the last reading would leave the dog
    // called for ever and the letter inflated with nobody breathing on it.
    let clock = 1000;
    const hand = new Hand();
    const sense = new BoardRoomSense(silentLogger(), hand, () => clock);
    await sense.start();

    for (let i = 0; i < 20; i += 1) hand.say('R 8 3 14');
    for (let i = 0; i < 12; i += 1) hand.say('R 400 56 520');
    expect(sense.read().whistle).toBeGreaterThan(0);

    clock += 101;
    expect(sense.read().whistle).toBe(0);
    expect(sense.read().level).toBe(0);
    sense.dispose();
  });

  it('does not let a boot banner pass for a living board', async () => {
    // The clock must be refreshed by readings, not by traffic. A board stuck
    // printing its banner is a board saying nothing about the room.
    let clock = 1000;
    const hand = new Hand();
    const sense = new BoardRoomSense(silentLogger(), hand, () => clock);
    await sense.start();
    for (let i = 0; i < 20; i += 1) hand.say('R 300 20 400');
    expect(sense.read().level).toBeGreaterThan(0);

    clock += 90;
    hand.say('Arduino room-sense ready');
    clock += 90;
    // 180 ms since the last actual reading, whatever else arrived meanwhile.
    expect(sense.read().level).toBe(0);
    sense.dispose();
  });

  it('reports a refusal instead of pretending to be open', async () => {
    const refused = new Hand(false);
    refused.refusal = 'denied';
    const sense = new BoardRoomSense(silentLogger(), refused);

    expect(await sense.start()).toBe(false);
    expect(sense.isOpen).toBe(false);
    expect(sense.refusedBecause).toBe('denied');
    // And it is silent, not undefined: `read` is called every frame regardless.
    expect(sense.read()).toEqual({ level: 0, clap: false, tongue: false, blow: 0, whistle: 0 });
    sense.dispose();
  });

  it('gives nothing up when asked to release the microphone', async () => {
    // The whole reason the class exists. `MicLevel.release` hands the device
    // to the speech recogniser; a board has nothing the recogniser wants, so
    // releasing must not close it — if it did, this would buy nothing at all.
    const hand = new Hand();
    const sense = new BoardRoomSense(silentLogger(), hand);
    await sense.start();

    sense.release();

    expect(sense.isOpen).toBe(true);
    expect(hand.closed).toBe(false);
    for (let i = 0; i < 20; i += 1) hand.say('R 8 3 14');
    hand.say('R 90 18 400 36');
    for (let i = 0; i < 4; i += 1) hand.say('R 8 3 14');
    expect(sense.read().clap).toBe(true);
    sense.dispose();
  });

  it('forgets the old room when a board is opened again', async () => {
    const hand = new Hand();
    const sense = new BoardRoomSense(silentLogger(), hand);
    await sense.start();
    // A shout, which sets the scale.
    for (let i = 0; i < 20; i += 1) hand.say('R 900 20 1000');
    sense.stop();

    await sense.start();
    for (let i = 0; i < 20; i += 1) hand.say('R 8 3 14');
    // An ordinary sound is ordinary again, not measured against the shout.
    const after = (() => {
      let last = sense.read();
      for (let i = 0; i < 5; i += 1) {
        hand.say('R 300 20 400');
        last = sense.read();
      }
      return last;
    })();
    expect(after.level).toBeGreaterThan(0);
    sense.dispose();
  });
});

describe('the board in software', () => {
  it('drives the whole chain with no hardware and no simulator', async () => {
    // The demo path and the test path are the same path. Wokwi cannot do this
    // part — it has no sound sensor of any kind and no way to carry a
    // simulated serial port into a web page — so if this did not work, a
    // laptop with no Uno on it could not run the feature at all.
    vi.useFakeTimers();
    const sense = new BoardRoomSense(silentLogger(), new FakeTransport(), () => Date.now());
    await sense.start();

    const seen = { clap: false, tongue: false, whistle: false, blow: false };
    // The scripted room is about nine seconds long.
    for (let tick = 0; tick < 500; tick += 1) {
      vi.advanceTimersByTime(20);
      const sound = sense.read();
      if (sound.clap) seen.clap = true;
      if (sound.tongue) seen.tongue = true;
      if (sound.whistle > 0.2) seen.whistle = true;
      if (sound.blow > 0.2) seen.blow = true;
    }

    expect(seen).toEqual({ clap: true, tongue: true, whistle: true, blow: true });
    sense.dispose();
    vi.useRealTimers();
  });
});
