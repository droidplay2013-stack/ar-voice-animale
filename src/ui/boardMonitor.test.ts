import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBoardMonitor } from './boardMonitor';
import { BoardRoomSense } from '@/audio/BoardRoomSense';
import { FakeTransport, type Scene } from '@/audio/FakeTransport';
import { MicLevel } from '@/audio/MicLevel';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';

const logger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/**
 * The panel that makes the claim checkable.
 *
 * Its presence and its absence both carry the argument: a board shows its own
 * protocol arriving, and the phone — which has no board behind it — shows
 * nothing, because there is nothing to show.
 */
describe('the board monitor', () => {
  it('starts hidden, with nothing to report', () => {
    const view = createBoardMonitor();
    expect(view.element.hasAttribute('hidden')).toBe(true);
    expect(view.element.textContent).toBe('');
  });

  it('shows the board\u2019s lines exactly as the board sent them', () => {
    // Not reformatted, not rounded, not translated. The whole value of the
    // panel is that what is on screen is what went down the wire.
    const view = createBoardMonitor();
    view.show('أردوينو محاكى', ['R 8 3 14', 'R 400 56 520'], 97);

    expect(view.element.hasAttribute('hidden')).toBe(false);
    const stream = view.element.querySelector('.board__stream') as HTMLElement;
    expect(stream.textContent).toBe('R 8 3 14\nR 400 56 520');
    // Left to right, whatever the page is: a serial line read the other way is
    // not the line the board sent.
    expect(stream.getAttribute('dir')).toBe('ltr');
  });

  it('names the transport and counts what has arrived', () => {
    const view = createBoardMonitor();
    view.show('أردوينو محاكى', ['R 1 0 2'], 512);

    expect(view.element.querySelector('.board__name')?.textContent).toBe('أردوينو محاكى');
    // The count is what separates a live board from a picture of one: it
    // climbs even through a passage where every reading is identical.
    expect(view.element.querySelector('.board__count')?.textContent).toBe('512');
  });

  it('hides again when there is no board', () => {
    const view = createBoardMonitor();
    view.show('أردوينو محاكى', ['R 1 0 2'], 3);
    view.clear();

    expect(view.element.hasAttribute('hidden')).toBe(true);
    expect(view.element.querySelector('.board__stream')?.textContent).toBe('');
  });
});

describe('what each source offers to show', () => {
  it('gives a board a monitor carrying the lines it actually parsed', async () => {
    const scenes: readonly Scene[] = [
      { reading: 'R 8 3 14', windows: 1 },
      // Not a reading. A boot banner must not reach the panel, or the game
      // appears to be reading something it ignores.
      { reading: 'booting room-sense', windows: 1 },
      { reading: 'R 400 56 520', windows: 1 },
    ];
    const sense = new BoardRoomSense(logger(), new FakeTransport(scenes, 1));
    await sense.start();
    await new Promise((settle) => setTimeout(settle, 30));

    const monitor = sense.monitor;
    expect(monitor.label).toBe('لوحة محاكاة');
    expect(monitor.count).toBeGreaterThan(0);
    expect(monitor.lines.length).toBeGreaterThan(0);
    for (const line of monitor.lines) expect(line).toMatch(/^R \d+ \d+ \d+$/);
    expect(monitor.lines.join(' ')).not.toContain('booting');
    sense.stop();
  });

  it('forgets the lines when the board stops, so a dead board looks dead', async () => {
    const sense = new BoardRoomSense(logger(), new FakeTransport(undefined, 1));
    await sense.start();
    await new Promise((settle) => setTimeout(settle, 20));
    expect(sense.monitor.count).toBeGreaterThan(0);

    sense.stop();
    expect(sense.monitor.lines).toHaveLength(0);
    expect(sense.monitor.count).toBe(0);
  });

  it('gives the phone no monitor at all, because there is no board', () => {
    // The other half of the demonstration. `MicLevel` must not invent one:
    // the panel is absent exactly when the arithmetic is not the board's.
    const phone = new MicLevel(logger());
    expect((phone as { monitor?: unknown }).monitor).toBeUndefined();
    phone.dispose();
  });
});

describe('what the game publishes, and when', () => {
  const GAME = readFileSync(join(process.cwd(), 'src/app/Game.ts'), 'utf8');
  const PUBLISH = GAME.slice(
    GAME.indexOf('private publishBoardLines'),
    GAME.indexOf('private publishRoomSound'),
  );

  it('says nothing at all when there is no board behind the ears', () => {
    // The panel's absence is half the demonstration, so it must come from the
    // absence of a board and not from a flag anybody could set: no monitor, no
    // event, no panel.
    // The watcher is the board on this path — the game's own ears are the
    // phone's microphone and have no monitor — and the room is still asked, for
    // a real board over USB.
    expect(PUBLISH).toContain('this.watcher?.monitor ?? room.monitor');
    expect(PUBLISH).toContain('if (!monitor) return;');
    // And the early return really does precede the emit.
    expect(PUBLISH.indexOf('if (!monitor) return;')).toBeLessThan(
      PUBLISH.indexOf("bus.emit('board:reading'"),
    );
  });

  it('repaints a few times a second rather than fifty', () => {
    // The board speaks every 20 ms. A panel repainted per reading is a blur,
    // and fifty events a second through the bus is real work for nothing.
    expect(PUBLISH).toContain('BOARD_MONITOR_PERIOD');
    const period = GAME.match(/const BOARD_MONITOR_PERIOD = (\d+)/);
    expect(period).not.toBeNull();
    const ms = Number(period![1]);
    expect(ms).toBeGreaterThanOrEqual(80);
    expect(ms).toBeLessThanOrEqual(400);
  });

  it('is asked for on every frame the room is open, whatever the phase', () => {
    // `publishRoomSound` returns early in phases where a noise would not be
    // acted on — during a question, for one. The monitor must not go dark
    // then: a stream that stops whenever the game is thinking looks broken.
    const room = GAME.slice(GAME.indexOf('private publishRoomSound'));
    const head = room.slice(0, room.indexOf('const playable'));
    expect(head).toContain('this.publishBoardLines(room);');
  });
});
