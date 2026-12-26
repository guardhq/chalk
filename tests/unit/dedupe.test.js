import { captureWarnings, createLogger, memoryTransport, runScript, tempDir } from './helpers.js';
import { Chalk, DedupeTransport } from '../../build/index.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';


const MINUTE = 60_000;

function setup(t, options) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'] });
  const inner = memoryTransport();
  const transport = new DedupeTransport(inner, options);
  const logger = new Chalk({ level: 'trace', console: false, labels: { client: true }, transports: [transport] });
  return { inner, logger, messages: () => inner.records.map(record => record.message) };
}


describe('dedupe transport', () => {
  it('writes the first error, then how often it repeated', (t) => {
    const { inner, logger, messages } = setup(t);
    for (let i = 0; i < 5; i++) logger.error('Query failed.', new Error('ECONNREFUSED'));
    assert.deepEqual(messages(), ['Query failed.']);

    t.mock.timers.tick(MINUTE);
    assert.deepEqual(messages(), ['Query failed.', 'Query failed. Error: ECONNREFUSED (repeated 4 times in 1m)']);
    assert.equal(inner.records[1].level, 'error');
    assert.deepEqual(inner.records[1].labels, ['client']);
  });

  it('waits longer while it keeps repeating, and starts over after a quiet window', (t) => {
    const { logger, messages } = setup(t);
    logger.warn('slow');
    logger.warn('slow');
    t.mock.timers.tick(MINUTE);
    logger.warn('slow');
    t.mock.timers.tick(MINUTE);
    assert.equal(messages().length, 2);
    t.mock.timers.tick(MINUTE);
    assert.equal(messages().at(-1), 'slow (repeated 1 time in 2m)');
    t.mock.timers.tick(4 * MINUTE);
    logger.warn('slow');
    assert.equal(messages().at(-1), 'slow');
  });

  it('only holds back warnings and errors that are the same', (t) => {
    const { logger, messages } = setup(t);
    logger.info('a');
    logger.info('a');
    logger.fatal('b');
    logger.fatal('b');
    logger.error('c', new Error('1'));
    logger.error('c', new Error('2'));
    logger.scope('db').error('c', new Error('1'));
    logger.warn('c');
    assert.equal(messages().length, 8);
  });

  it('writes everything past maxKeys', (t) => {
    const { logger, messages } = setup(t, { maxKeys: 1 });
    for (let i = 0; i < 2; i++) for (const text of ['a', 'b']) logger.warn(text);
    assert.deepEqual(messages(), ['a', 'b', 'b']);
  });

  it('writes pending counts before a fatal()', (t) => {
    const { logger, messages } = setup(t);
    logger.warn('x');
    logger.warn('x');
    logger.fatal('down');
    assert.deepEqual(messages(), ['x', 'x (repeated 1 time in 1s)', 'down']);
  });

  it('writes pending counts on flush() and close()', async (t) => {
    const { logger, messages } = setup(t);
    for (const finish of [() => logger.flush(), () => logger.close()]) {
      logger.warn('x');
      logger.warn('x');
      await finish();
      assert.match(messages().at(-1), /^x \(repeated \d times? in 1s\)$/);
    }
  });

  it('writes pending counts when the process exits', () => {
    const temp = tempDir('dedupe');
    const file = path.join(temp.dir, 'bot.log');
    const { status } = runScript(`
      const file = new chalk.FileTransport({ path: ${JSON.stringify(file)} });
      const logger = new chalk.Chalk({ console: false, transports: [new chalk.DedupeTransport(file)] });
      for (let i = 0; i < 3; i++) logger.error('down');
      process.exit(3);
    `);
    assert.equal(status, 3);
    assert.match(fs.readFileSync(file, 'utf8'), /\[ERROR\] down\n.*\[ERROR\] down \(repeated 2 times in 1s\)\n$/);
    temp.cleanup();
  });

  it('sends pending counts to the webhook before the process runs out of work', () => {
    const { stdout } = runScript(`
      globalThis.fetch = async (url, init) => {
        for (const embed of JSON.parse(init.body).embeds) console.log(embed.description.split('\\n')[1]);
        return new Response(null, { status: 204 });
      };
      const logger = new chalk.Chalk({ console: false, dedupe: true, webhook: 'https://discord.com/api/webhooks/1/token' });
      for (let i = 0; i < 3; i++) logger.error('down');
    `);
    assert.equal(stdout, 'down\ndown (repeated 2 times in 1s)\n');
  });

  it('can\'t crash the app when the wrapped transport throws later', async (t) => {
    t.mock.timers.enable({ apis: ['Date', 'setInterval'] });
    let broken = false;
    const inner = { write() { if (broken) throw new Error('disk full'); } };
    const logger = new Chalk({ console: false, transports: [new DedupeTransport(inner)] });
    logger.warn('x');
    logger.warn('x');
    broken = true;
    const warnings = await captureWarnings(() => t.mock.timers.tick(MINUTE));
    assert.match(warnings[0].message, /disk full/);
  });

  it('is one option away for the console, file and webhook, and leaves your own transports alone', () => {
    const own = memoryTransport();
    const { logger, stream } = createLogger({ colors: true, dedupe: true, transports: [own] });
    for (let i = 0; i < 3; i++) logger.error('down');
    logger.fatal('stopping');
    assert.equal(stream.lines.length, 3);
    assert.match(stream.lines[1], /down \(repeated 2 times in 1s\)$/);
    assert.equal(own.records.length, 4);
    assert.ok(logger.red('x').includes('\x1b['), 'color methods still work');
  });

  it('checks the dedupe option, and closes the file when it\'s wrong', () => {
    const temp = tempDir('dedupe-option');
    const openFiles = () => fs.readdirSync('/dev/fd').length;
    const before = openFiles();
    for (const dedupe of ['yes', { windowMs: -1 }]) {
      assert.throws(() => new Chalk({ console: false, file: path.join(temp.dir, 'bot.log'), dedupe }), { code: 'InvalidOption', message: /"dedupe/ });
    }
    assert.equal(openFiles(), before);
    temp.cleanup();
  });

  it('keeps the wrapped transport\'s level, and checks its options', () => {
    assert.equal(new DedupeTransport(memoryTransport({ level: 'error' })).level, 'error');
    assert.throws(() => new DedupeTransport(), { code: 'InvalidOption' });
    for (const options of [{ windowMs: 0 }, { maxWindowMs: NaN }, { maxKeys: '5' }]) {
      assert.throws(() => new DedupeTransport(memoryTransport(), options), { code: 'InvalidOption', message: /"dedupe\./ });
    }
  });
});
