import { describe, expect, it, vi } from 'vitest';
import { LogLevel, Logger, MemorySink } from '@/core/Logger';
import { SerialTransport } from './SerialTransport';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** A port that delivers exactly the chunks a test hands it. */
function portOf(chunks: readonly string[]) {
  const encoder = new TextEncoder();
  let at = 0;
  const port = {
    opened: false,
    readable: new ReadableStream<BufferSource>({
      pull(controller) {
        if (at >= chunks.length) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(chunks[at] as string));
        at += 1;
      },
    }),
    open: vi.fn(() => {
      port.opened = true;
      return Promise.resolve();
    }),
    close: vi.fn(() => Promise.resolve()),
  };
  return port;
}

/** Installs a `navigator.serial` for the length of one test. */
function withSerial(api: unknown): () => void {
  const had = Object.getOwnPropertyDescriptor(navigator, 'serial');
  Object.defineProperty(navigator, 'serial', { value: api, configurable: true });
  return () => {
    if (had) Object.defineProperty(navigator, 'serial', had);
    else Reflect.deleteProperty(navigator as object, 'serial');
  };
}

/** Lets the stream's microtasks drain. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('the board over USB', () => {
  it('cuts the stream into lines, however the chunks happened to fall', async () => {
    // **The bug this is here for.** A serial read returns whatever arrived,
    // not a line: one read can split a reading in half and the next can carry
    // two and a half. Treating a chunk as a line would tear most readings,
    // and `parseReading` would then correctly refuse them — leaving a board
    // that is plainly connected and reports almost nothing.
    const port = portOf(['R 10 3 20\nR 1', '1 4 21\nR 12 5 2', '2\nR 13 6 23\n']);
    const undo = withSerial({
      requestPort: () => Promise.resolve(port),
      getPorts: () => Promise.resolve([port]),
    });

    const seen: string[] = [];
    const transport = new SerialTransport(silentLogger());
    expect(await transport.open((line) => seen.push(line))).toBe(true);
    await settle();

    expect(seen).toEqual(['R 10 3 20', 'R 11 4 21', 'R 12 5 22', 'R 13 6 23']);
    undo();
  });

  it('does not deliver a half-line that has not been terminated', async () => {
    // The remainder is carried, not guessed at. A trailing fragment is not a
    // reading until its newline arrives.
    const port = portOf(['R 10 3 20\nR 11 4']);
    const undo = withSerial({
      requestPort: () => Promise.resolve(port),
      getPorts: () => Promise.resolve([port]),
    });

    const seen: string[] = [];
    const transport = new SerialTransport(silentLogger());
    await transport.open((line) => seen.push(line));
    await settle();

    expect(seen).toEqual(['R 10 3 20']);
    undo();
  });

  it('raises a chooser only when pairing, never when opening', async () => {
    // The gesture rule. `open` runs after an await inside the game, where a
    // chooser would be refused by the browser — so it must use what was
    // already granted and nothing else.
    const port = portOf(['R 10 3 20\n']);
    const requestPort = vi.fn(() => Promise.resolve(port));
    const undo = withSerial({ requestPort, getPorts: () => Promise.resolve([port]) });

    const transport = new SerialTransport(silentLogger());
    await transport.open(() => undefined);
    expect(requestPort, 'opening raised a port chooser').not.toHaveBeenCalled();

    await transport.pair();
    expect(requestPort).toHaveBeenCalledTimes(1);
    undo();
  });

  it('says it was refused when no board has ever been paired', async () => {
    const undo = withSerial({
      requestPort: () => Promise.reject(new Error('no')),
      getPorts: () => Promise.resolve([]),
    });

    const transport = new SerialTransport(silentLogger());
    expect(await transport.open(() => undefined)).toBe(false);
    expect(transport.refusal).toBe('denied');
    undo();
  });

  it('tells an absent API apart from an insecure page', async () => {
    // Both look identical from here — the property is simply missing — and an
    // adult can do something about exactly one of them.
    const undo = withSerial(undefined);
    const secure = Object.getOwnPropertyDescriptor(globalThis, 'isSecureContext');
    Object.defineProperty(globalThis, 'isSecureContext', { value: false, configurable: true });

    const transport = new SerialTransport(silentLogger());
    expect(await transport.open(() => undefined)).toBe(false);
    expect(transport.refusal).toBe('insecure');

    Object.defineProperty(globalThis, 'isSecureContext', { value: true, configurable: true });
    expect(await transport.open(() => undefined)).toBe(false);
    expect(transport.refusal).toBe('unsupported');

    if (secure) Object.defineProperty(globalThis, 'isSecureContext', secure);
    undo();
  });
});
