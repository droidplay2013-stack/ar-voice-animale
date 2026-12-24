import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { MusicAnalyser } from './MusicAnalyser';

/** What the fake microphone's analyser reports in every band. */
let heard = 0;
let connections: [string, string][] = [];
let now = 0;

class Node {
  fftSize = 1024;
  frequencyBinCount = 512;
  smoothingTimeConstant = 0;
  constructor(readonly name: string) {}
  connect(to: Node): void {
    connections.push([this.name, to.name]);
  }
  disconnect(): void {}
  getByteFrequencyData(into: Uint8Array): void {
    into.fill(this.name === 'analyser 2' ? heard : 0);
  }
}

class FakeContext {
  sampleRate = 48000;
  destination = new Node('speaker');
  private made = 0;
  createAnalyser(): Node {
    return new Node(`analyser ${++this.made}`);
  }
  createMediaElementSource(): Node {
    return new Node('track');
  }
  createMediaStreamSource(): Node {
    return new Node('microphone');
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

const track = { stop: vi.fn() };
const ask = vi.fn();

function make(): MusicAnalyser {
  return new MusicAnalyser(Logger.create(LogLevel.Silent, new MemorySink()));
}

function hear(music: MusicAnalyser, seconds: number, level: number, deaf = false): number {
  heard = level;
  let energy = 0;
  for (let i = 0; i < seconds * 60; i++) {
    now += 1000 / 60;
    energy = music.read(deaf).energy;
  }
  return energy;
}

describe('the party listening to the microphone', () => {
  beforeEach(() => {
    connections = [];
    now = 1000;
    track.stop.mockClear();
    ask.mockReset().mockResolvedValue({ getTracks: () => [track] });
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: ask } });
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('never sends the microphone to the speaker', async () => {
    const music = make();
    expect(await music.listen()).toBe(true);
    expect(music.isPlaying).toBe(true);
    expect(connections).toContainEqual(['microphone', 'analyser 2']);
    expect(connections.some(([from]) => from === 'analyser 2')).toBe(false);
  });

  it('is still in a quiet room and moves when there is music', async () => {
    const music = make();
    await music.listen();
    expect(hear(music, 3, 85)).toBeLessThan(0.02);
    expect(hear(music, 0.5, 190)).toBeGreaterThan(0.3);
  });

  it('does not hear the genie speaking', async () => {
    const music = make();
    await music.listen();
    hear(music, 2, 60);
    expect(hear(music, 1, 200, true)).toBeLessThan(0.02);
  });

  it('lets go of the microphone for a song, and for stopping', async () => {
    const music = make();
    await music.listen();
    await music.play('/a.m4a');
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(music.isListening).toBe(false);

    await music.listen();
    music.pause();
    expect(track.stop).toHaveBeenCalledTimes(2);
  });

  it('closes a microphone that arrives after it stopped being wanted', async () => {
    let grant: (stream: unknown) => void = () => {};
    ask.mockReturnValue(new Promise((done) => (grant = done)));
    const music = make();
    const opening = music.listen();
    music.pause();
    grant({ getTracks: () => [track] });
    expect(await opening).toBeUndefined();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(music.isPlaying).toBe(false);
  });

  it('says so when it is refused', async () => {
    ask.mockRejectedValue(new Error('denied'));
    const music = make();
    expect(await music.listen()).toBe(false);
    expect(music.isPlaying).toBe(false);
  });
});
