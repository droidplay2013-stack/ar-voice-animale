import { describe, expect, it } from 'vitest';
import { Logger, LogLevel, MemorySink } from './Logger';

describe('Logger', () => {
  it('filters records below the active level', () => {
    const sink = new MemorySink();
    const logger = Logger.create(LogLevel.Warn, sink);

    logger.debug('hidden');
    logger.info('hidden');
    logger.warn('shown');
    logger.error('shown');

    expect(sink.records.map((record) => record.message)).toEqual(['shown', 'shown']);
  });

  it('tags records with the child scope', () => {
    const sink = new MemorySink();
    const logger = Logger.create(LogLevel.Debug, sink).child('ARManager');

    logger.info('session started', { id: 1 });

    expect(sink.records[0]?.scope).toBe('ARManager');
    expect(sink.records[0]?.args).toEqual([{ id: 1 }]);
  });

  it('propagates a level change to existing children', () => {
    const sink = new MemorySink();
    const parent = Logger.create(LogLevel.Info, sink);
    const child = parent.child('Voice');

    parent.setLevel(LogLevel.Silent);
    child.error('dropped');

    expect(sink.records).toHaveLength(0);
  });

  it('drops the oldest record when the memory sink is full', () => {
    const sink = new MemorySink(2);
    const logger = Logger.create(LogLevel.Debug, sink);

    logger.info('a');
    logger.info('b');
    logger.info('c');

    expect(sink.records.map((record) => record.message)).toEqual(['b', 'c']);
  });
});
