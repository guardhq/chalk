import { captureWarnings, createLogger, memoryTransport } from './helpers.js';
import { Chalk } from '../../build/index.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';


describe('custom transports', () => {
  it('receive records, with the arguments worked out', () => {
    const transport = memoryTransport();
    const { logger } = createLogger({ labels: { client: true }, fields: { app: 'guard' }, transports: [transport] });
    const error = new Error('boom');
    logger.scope('db').warn('Query', { table: 'cases' }, 'failed', error);

    const [record] = transport.records;
    assert.equal(record.type, 'warn');
    assert.equal(record.level, 'warn');
    assert.equal(record.severity, 40);
    assert.equal(typeof record.time, 'number');
    assert.deepEqual(record.labels, ['client', 'db']);
    assert.equal(record.message, 'Query failed');
    assert.equal(record.error, error);
    assert.deepEqual(record.fields, { app: 'guard', table: 'cases' });
    assert.equal(record.args.length, 4);
  });

  it('can\'t break logging by throwing anything, even a Symbol', async () => {
    const { logger, stream } = createLogger({ transports: [{ write() { throw Symbol('odd'); } }] });
    const warnings = await captureWarnings(() => logger.info('still logged'));
    assert.deepEqual(stream.lines, ['[INFO] still logged']);
    assert.match(warnings[0].message, /Symbol\(odd\)/);
  });

  it('can\'t break logging by throwing, and are reported once', async () => {
    const broken = { write() { throw new Error('transport down'); } };
    const { logger, stream } = createLogger({ transports: [broken] });
    const warnings = await captureWarnings(() => {
      logger.info('first');
      logger.info('second');
    });
    assert.deepEqual(stream.lines, ['[INFO] first', '[INFO] second']);
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].code, 'CHALK_TRANSPORT_FAILED');
    assert.match(warnings[0].message, /transport down/);
  });

  it('are flushed & closed with the logger, even when they fail', async () => {
    const calls = [];
    const transport = { write() {}, flush: async () => calls.push('flush'), close: async () => { calls.push('close'); throw new Error('nope'); } };
    const logger = new Chalk({ console: false, transports: [transport] });
    await logger.flush();
    const warnings = await captureWarnings(() => logger.close());
    assert.deepEqual(calls, ['flush', 'close']);
    assert.equal(warnings.length, 1);
  });

  it('must have a write() method', () => {
    assert.throws(() => new Chalk({ transports: [{}] }), { code: 'InvalidTransport' });
    assert.throws(() => new Chalk({ transports: {} }), { code: 'InvalidOption' });
  });
});
