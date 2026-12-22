import { describe, expect, it } from 'vitest';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { BoardRoomSense } from './BoardRoomSense';
import { chooseRoomSense } from './chooseRoomSense';
import { MicLevel } from './MicLevel';
import {
  DEFAULT_SOURCE,
  readRoomSenseSource,
  SOURCE_LABELS,
  writeRoomSenseSource,
} from './roomSensePreference';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

describe('choosing where the room is heard', () => {
  it('gives the phone’s microphone by default', () => {
    expect(chooseRoomSense(silentLogger(), DEFAULT_SOURCE)).toBeInstanceOf(MicLevel);
    expect(DEFAULT_SOURCE).toBe('phone');
  });

  it('gives a board when a board is asked for', () => {
    expect(chooseRoomSense(silentLogger(), 'board')).toBeInstanceOf(BoardRoomSense);
    expect(chooseRoomSense(silentLogger(), 'simulated')).toBeInstanceOf(BoardRoomSense);
  });

  it('never opens anything, because a port chooser needs a tap', () => {
    // Web Serial refuses `requestPort` outside a gesture. A chooser that
    // opened here would be a chooser that is always refused.
    const sense = chooseRoomSense(silentLogger(), 'simulated');
    expect(sense.isOpen).toBe(false);
    sense.dispose();
  });
});

describe('remembering the choice', () => {
  const memory = (): Storage => {
    const held = new Map<string, string>();
    return {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => void held.set(key, value),
    } as unknown as Storage;
  };

  it('keeps what was chosen', () => {
    const store = memory();
    writeRoomSenseSource('board', store);
    expect(readRoomSenseSource(store)).toBe('board');
  });

  it('falls back rather than trusting a stored value', () => {
    // A key in a child's browser can hold anything — an older build wrote a
    // different vocabulary, or somebody edited it.
    const store = memory();
    store.setItem('ar-voice-animals:room-sense', 'arduino-mega-over-wifi');
    expect(readRoomSenseSource(store)).toBe(DEFAULT_SOURCE);
  });

  it('survives a browser that refuses storage outright', () => {
    // Private mode throws on access rather than returning nothing, and a
    // settings read must never be able to stop the game starting.
    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    } as unknown as Storage;

    expect(readRoomSenseSource(throwing)).toBe(DEFAULT_SOURCE);
    expect(() => writeRoomSenseSource('board', throwing)).not.toThrow();
  });

  it('has a label for every source it can store', () => {
    // A source with no label is a blank row on the start page.
    for (const source of ['phone', 'board', 'simulated'] as const) {
      const label = SOURCE_LABELS[source];
      expect(label.where.length, source).toBeGreaterThan(0);
      expect(label.name.length, source).toBeGreaterThan(0);
      expect(label.detail.length, source).toBeGreaterThan(0);
    }
  });
});
