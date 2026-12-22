import type { Logger } from '@/core/Logger';
import type { BoardRefusal, BoardTransport } from './BoardTransport';

/**
 * The slice of the Web Serial API this needs, declared rather than depended on.
 *
 * The project's own habit — `WebSpeechRecognizer` declares `BrowserRecognition`
 * the same way. A types package for an API used in one file is a dependency
 * that has to be kept in step for no gain, and a narrow declaration says
 * exactly which three calls are relied on, which a package never does.
 */
interface SerialLike {
  readonly readable: ReadableStream<BufferSource> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
}

interface SerialApi {
  requestPort(): Promise<SerialLike>;
  /** Ports this origin has already been granted, across visits. */
  getPorts(): Promise<SerialLike[]>;
}

/** What `navigator` looks like where Web Serial exists. */
interface NavigatorWithSerial {
  readonly serial?: SerialApi;
}

/**
 * The USB cable, through the Web Serial API.
 *
 * **The one certain path in this feature.** Chrome and Edge have had Web
 * Serial on the desktop since version 89; on Android it arrived in 2026 and
 * wants Android 17 for a wired port, and Safari has never had it. So this is
 * the laptop's transport and the development one — which is exactly what is
 * wanted, because it means the board can be brought up and the arithmetic
 * checked against a real room without a radio being involved at all.
 *
 * **A chooser needs a gesture, and the game has none where it needs one.**
 * `requestPort` must be called from a click or a tap or the browser refuses
 * it. The game opens its ears inside `openMicrophone`, which runs after an
 * `await chooseRecognition(...)` — and a promise resolution is not a gesture,
 * so a chooser raised there may simply be refused.
 *
 * Hence the split. `pair()` is called from the switch on the start page, which
 * is a real click, and raises the chooser. `open()` is called later by the
 * game and never raises one: it uses `getPorts()`, the list this origin has
 * already been granted, which survives a reload. So the adult picks the board
 * once, where they are already looking, and every session after that connects
 * without anybody being asked anything.
 */
export class SerialTransport implements BoardTransport {
  readonly label = 'أردوينو عبر USB';

  private port: SerialLike | undefined;
  private reader: ReadableStreamDefaultReader<string> | undefined;
  private closing = false;
  /** Why the last attempt failed, for the status row to show. */
  refusal: BoardRefusal;

  constructor(
    private readonly logger: Logger,
    private readonly baudRate = 115200,
  ) {}

  /**
   * Asks the adult to pick a board. **Must be called from a click or a tap.**
   *
   * Once granted, the choice belongs to the origin and `open()` finds it on
   * its own from then on, including after a reload.
   */
  async pair(): Promise<boolean> {
    const api = this.api();
    if (!api) return false;

    try {
      await api.requestPort();
    } catch (error) {
      // Closing the chooser throws, and is not a fault: it is an answer.
      this.refusal = 'denied';
      this.logger.info('no board was picked', { error: String(error) });
      return false;
    }
    this.refusal = undefined;
    return true;
  }

  async open(onLine: (line: string) => void): Promise<boolean> {
    const api = this.api();
    if (!api) return false;

    // Never a chooser here — see the class comment. Only what was already
    // granted, which is what makes every session after the first silent.
    let granted: SerialLike[] = [];
    try {
      granted = await api.getPorts();
    } catch (error) {
      this.logger.warn('the granted ports could not be read', { error: String(error) });
    }

    const port = granted[0];
    if (!port) {
      this.refusal = 'denied';
      this.logger.info('no board has been paired with this site yet');
      return false;
    }

    try {
      await port.open({ baudRate: this.baudRate });
    } catch (error) {
      // Already open from another tab, or unplugged since it was granted. A
      // granted port that will not open is, to the game, the same as no port.
      this.refusal = 'denied';
      this.logger.info('the board would not open', { error: String(error) });
      return false;
    }

    this.port = port;
    this.refusal = undefined;
    this.closing = false;
    void this.pump(onLine);
    return true;
  }

  /**
   * The API, or nothing, with the reason recorded.
   *
   * Two refusals wear the same symptom and an adult can act on one of them:
   * on plain http the API is simply absent, exactly as it is in a browser that
   * never had it.
   */
  private api(): SerialApi | undefined {
    const api = (navigator as unknown as NavigatorWithSerial).serial;
    if (api) return api;
    this.refusal = globalThis.isSecureContext === false ? 'insecure' : 'unsupported';
    this.logger.info(`no Web Serial here: ${this.refusal}`);
    return undefined;
  }

  /**
   * Reads for as long as the port is open, cutting the stream into lines.
   *
   * **Chunks are not lines.** A serial read returns whatever arrived, which
   * splits lines across chunks and joins several into one. A reader that
   * treated each chunk as a reading would parse a torn line as nonsense — and
   * `parseReading` would reject it, which is right, but then every other
   * reading would be dropped. The remainder is carried instead.
   */
  private async pump(onLine: (line: string) => void): Promise<void> {
    const port = this.port;
    if (!port?.readable) return;

    const decoder = new TextDecoderStream();
    const closed = port.readable.pipeTo(decoder.writable).catch(() => undefined);
    this.reader = decoder.readable.getReader();

    let rest = '';
    try {
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        rest += value ?? '';
        const lines = rest.split('\n');
        // The last piece is whatever has not been terminated yet.
        rest = lines.pop() ?? '';
        for (const line of lines) onLine(line);
      }
    } catch (error) {
      if (!this.closing) this.logger.warn('the board stopped talking', { error: String(error) });
    } finally {
      this.reader?.releaseLock();
      this.reader = undefined;
      await closed;
    }
  }

  async close(): Promise<void> {
    this.closing = true;
    try {
      await this.reader?.cancel();
    } catch {
      // A port unplugged mid-read throws on cancel. There is nothing to do
      // about it and nothing worth telling anyone.
    }
    this.reader = undefined;
    try {
      await this.port?.close();
    } catch {
      // Same.
    }
    this.port = undefined;
  }
}
