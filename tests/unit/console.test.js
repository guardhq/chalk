import { createLogger, memoryStream, memoryTransport, runScript, tick } from './helpers.js';
import { Chalk, ConsoleTransport } from '../../build/index.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';


describe('console transport', () => {
  it('writes to terminals right away', () => {
    const { logger, stream } = createLogger();
    logger.info('a');
    assert.equal(stream.writes.length, 1);
  });

  it('writes the lines logged in a task together, to other streams', async () => {
    const { logger, stream } = createLogger({ stream: { isTTY: false } });
    logger.info('a');
    logger.info('b');
    assert.equal(stream.writes.length, 0);
    await tick();
    assert.deepEqual(stream.writes, ['[INFO] a\n[INFO] b\n']);
  });

  it('keeps the order of lines from different loggers writing to the same stream', async () => {
    const stream = memoryStream({ isTTY: false });
    const pretty = new Chalk({ timestamps: false, console: { stream } });
    const json = new Chalk({ format: 'json', console: { stream } });
    pretty.info('one');
    json.info('two');
    pretty.info('three');
    await json.close();
    json.info('four');
    pretty.info('five');
    await tick();
    assert.deepEqual(stream.lines.map(line => (line.startsWith('{') ? JSON.parse(line).msg : line)), ['[INFO] one', 'two', '[INFO] three', 'four', '[INFO] five']);
  });

  it('writes right away after fatal(), as a crash usually follows', () => {
    const { logger, stream } = createLogger({ stream: { isTTY: false } });
    logger.info('a');
    logger.fatal('b');
    assert.deepEqual(stream.writes, ['[INFO] a\n[FATAL] b\n']);
  });

  it('writes what\'s buffered when the process exits, even when it crashes', () => {
    for (const ending of ['throw new Error("crash")', 'process.exit(3)', 'Promise.reject(new Error("rejected"))']) {
      const { stdout, status } = runScript(`
        const logger = new chalk.Chalk({ timestamps: false });
        logger.info('before the crash');
        ${ending};
      `);
      assert.equal(stdout, '[INFO] before the crash\n', ending);
      assert.notEqual(status, 0);
    }
  });

  it('writes lines logged while the process exits', () => {
    for (const ending of ['process.exit(0)', 'setTimeout(() => { throw new Error("crash"); })']) {
      const { stdout } = runScript(`
        const logger = new chalk.Chalk({ timestamps: false });
        process.on('exit', (code) => logger.warn('exiting with code', code));
        logger.info('started');
        ${ending};
      `);
      assert.equal(stdout, `[INFO] started\n[WARN] exiting with code ${ending.startsWith('process') ? 0 : 1}\n`, ending);
    }
  });

  it('can be added as a transport, e.g. for errors on stderr', () => {
    const stdout = memoryStream();
    const stderr = memoryStream();
    const logger = new Chalk({ colors: false, timestamps: false, console: { stream: stdout }, transports: [new ConsoleTransport({ stream: stderr, level: 'error', format: 'json' })] });
    logger.info('fine');
    logger.error('broken');
    assert.deepEqual(stdout.lines, ['[INFO] fine', '[ERROR] broken']);
    assert.deepEqual(stderr.lines.map(line => JSON.parse(line).msg), ['broken']);
  });

  it('can be turned off', () => {
    const transport = memoryTransport();
    const logger = new Chalk({ console: false, transports: [transport] });
    logger.info('only here');
    assert.equal(transport.records.length, 1);
  });
});
