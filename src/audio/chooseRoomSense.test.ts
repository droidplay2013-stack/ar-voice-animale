import { describe, expect, it } from 'vitest';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { BoardRoomSense } from './BoardRoomSense';
import { ArduinoTransport } from './ArduinoTransport';
import { FakeTransport } from './FakeTransport';
import { chooseDemoSense, chooseRoomSense } from './chooseRoomSense';
import { MicLevel } from './MicLevel';
import {
  DEFAULT_SOURCE,
  readRoomSenseSource,
  SOURCE_LABELS,
  writeRoomSenseSource,
} from './roomSensePreference';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** The transport a `BoardRoomSense` was built around. */
const transportOf = (sense: unknown): unknown =>
  (sense as { transport?: unknown }).transport;

describe('the ears the game plays on', () => {
  it('is the phone’s microphone, whatever is stored', () => {
    // **The regression this is here to stop.** A board was allowed to decide
    // the running game's effects, and the letter inflated with nobody speaking
    // on a laptop while the four noises stopped separating on a phone. The FFT
    // is the measured instrument; the board is the demonstration.
    for (const stored of ['phone', 'board', 'simulated'] as const) {
      localStorage.clear();
      writeRoomSenseSource(stored);
      expect(chooseRoomSense(silentLogger()), stored).toBeInstanceOf(MicLevel);
    }
    localStorage.clear();
  });

  it('cannot be asked for anything else', () => {
    // A function that cannot pick the wrong source cannot regress this way
    // again, so it takes no source to pick from.
    expect(chooseRoomSense).toHaveLength(1);
  });
});

describe('the ears the demonstration runs on', () => {
  it('gives the phone’s microphone by default', () => {
    expect(chooseDemoSense(silentLogger(), DEFAULT_SOURCE)).toBeInstanceOf(MicLevel);
    expect(DEFAULT_SOURCE).toBe('phone');
  });

  it('gives a board when a board is asked for', () => {
    expect(chooseDemoSense(silentLogger(), 'board')).toBeInstanceOf(BoardRoomSense);
    const simulated = chooseDemoSense(silentLogger(), 'simulated');
    expect(simulated).toBeInstanceOf(BoardRoomSense);
    // **Which board, not merely that it is one.** The scripted `FakeTransport`
    // replays fixed readings and cannot hear the child at all, so a chooser
    // that handed it back here would give a bench that looks alive and answers
    // nobody. It stays, for the tests.
    expect(transportOf(simulated)).toBeInstanceOf(ArduinoTransport);
    expect(transportOf(simulated)).not.toBeInstanceOf(FakeTransport);
  });

  it('never opens anything, because a port chooser needs a tap', () => {
    // Web Serial refuses `requestPort` outside a gesture. A chooser that
    // opened here would be a chooser that is always refused.
    const sense = chooseDemoSense(silentLogger(), 'simulated');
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

/**
 * Which ears take the phone's microphone.
 *
 * One answer now, and that is the point: the game plays on the phone's
 * microphone whatever the start page is demonstrating, so the dog mode's gate
 * — Android refuses `SpeechRecognition` and `getUserMedia` the device together
 * — applies always, with nothing to read and nothing to get wrong.
 */
describe('which ears take the phone', () => {
  it('is not a question the game asks any more', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const game = readFileSync(join(process.cwd(), 'src/app/Game.ts'), 'utf8');

    // The gate is unconditional, as it was before a board could answer it.
    expect(game).toContain('if (!noisesCanShareMicrophone()) return;');
    expect(game).not.toContain('usesThePhoneMicrophone');
  });
});
