export enum LogLevel {
  Debug = 10,
  Info = 20,
  Warn = 30,
  Error = 40,
  Silent = 100,
}

export interface LogRecord {
  level: LogLevel;
  scope: string;
  message: string;
  args: readonly unknown[];
  timestamp: number;
}

/** Where log records end up. Swappable so tests (or an on-screen debug panel) can capture them. */
export interface LogSink {
  write(record: LogRecord): void;
}

export class ConsoleSink implements LogSink {
  write(record: LogRecord): void {
    const prefix = `[${record.scope}]`;
    switch (record.level) {
      case LogLevel.Debug:
        console.debug(prefix, record.message, ...record.args);
        break;
      case LogLevel.Info:
        console.info(prefix, record.message, ...record.args);
        break;
      case LogLevel.Warn:
        console.warn(prefix, record.message, ...record.args);
        break;
      default:
        console.error(prefix, record.message, ...record.args);
        break;
    }
  }
}

/** Keeps the last N records in memory. Used by tests and, later, the in-app debug overlay. */
export class MemorySink implements LogSink {
  readonly records: LogRecord[] = [];

  constructor(private readonly capacity = 200) {}

  write(record: LogRecord): void {
    this.records.push(record);
    if (this.records.length > this.capacity) this.records.shift();
  }
}

export class FanOutSink implements LogSink {
  constructor(private readonly sinks: readonly LogSink[]) {}

  write(record: LogRecord): void {
    for (const sink of this.sinks) sink.write(record);
  }
}

/** Shared, mutable level holder so `setLevel` affects a logger and all of its children. */
interface LevelRef {
  value: LogLevel;
}

/**
 * Scoped logger. Every subsystem gets its own via `logger.child('ARManager')`
 * so log output stays greppable as the codebase grows.
 */
export class Logger {
  private constructor(
    private readonly scope: string,
    private readonly levelRef: LevelRef,
    private readonly sink: LogSink,
  ) {}

  static create(level: LogLevel = LogLevel.Info, sink: LogSink = new ConsoleSink()): Logger {
    return new Logger('app', { value: level }, sink);
  }

  child(scope: string): Logger {
    return new Logger(scope, this.levelRef, this.sink);
  }

  setLevel(level: LogLevel): void {
    this.levelRef.value = level;
  }

  debug(message: string, ...args: unknown[]): void {
    this.log(LogLevel.Debug, message, args);
  }

  info(message: string, ...args: unknown[]): void {
    this.log(LogLevel.Info, message, args);
  }

  warn(message: string, ...args: unknown[]): void {
    this.log(LogLevel.Warn, message, args);
  }

  error(message: string, ...args: unknown[]): void {
    this.log(LogLevel.Error, message, args);
  }

  private log(level: LogLevel, message: string, args: readonly unknown[]): void {
    if (level < this.levelRef.value) return;
    this.sink.write({ level, scope: this.scope, message, args, timestamp: Date.now() });
  }
}
