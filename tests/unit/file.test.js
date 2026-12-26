import { BUILD, captureWarnings, memoryStream, runScript, tempDir } from './helpers.js';
import { Chalk, FileTransport } from '../../build/index.js';
import { describe, it, before, after } from 'node:test';
import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';


const withoutTimestamps = (text) => text.replace(/^\[\d{4}-\d\d-\d\d [\d:.]+\] /gm, '');
const openFiles = () => fs.readdirSync('/dev/fd').length;


describe('file transport', () => {
  let temp;
  before(() => { temp = tempDir('file'); });
  after(() => temp.cleanup());

  it('appends plain lines, creating the folder', async () => {
    const file = path.join(temp.dir, 'nested/folder/bot.log');
    const logger = new Chalk({ console: { stream: memoryStream({ colorDepth: 24 }) }, labels: { worker: 'orange' }, file });
    logger.info(logger.bGreen('[READY]'), 'Worker pool initialized.');
    assert.ok(logger.bGreen('x').includes('\x1b['));
    logger.warn('Worker #3 stalled.');
    await logger.close();

    const lines = fs.readFileSync(file, 'utf8').split('\n');
    assert.match(lines[0], /^\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}\] \[WORKER\] \[INFO\] \[READY\] Worker pool initialized\.$/);
    assert.match(lines[1], /\[WORKER\] \[WARN\] Worker #3 stalled\.$/);
    assert.equal(lines[2], '');
  });

  it('is closed when a later option is invalid', () => {
    const file = path.join(temp.dir, 'invalid.log');
    const before = openFiles();
    assert.throws(() => new Chalk({ console: false, file, webhook: 'not a url' }), { code: 'InvalidWebhookURL' });
    assert.equal(openFiles(), before);
  });

  it('always has timestamps, and can write JSON', async () => {
    const plain = path.join(temp.dir, 'plain.log');
    const json = path.join(temp.dir, 'json.log');
    const logger = new Chalk({ console: false, timestamps: false, file: plain, transports: [new FileTransport({ path: json, format: 'json', level: 'warn' })] });
    logger.info('info');
    logger.warn('warn');
    await logger.close();

    assert.match(fs.readFileSync(plain, 'utf8'), /^\[\d{4}-\d\d-\d\d [\d:.]+\] \[INFO\] info\n/);
    const lines = fs.readFileSync(json, 'utf8').trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(lines.map(line => line.msg), ['warn']);
  });

  it('shares the file between loggers, and keeps working after close()', async () => {
    const file = path.join(temp.dir, 'shared.log');
    const one = new Chalk({ console: false, file });
    const two = new Chalk({ console: false, file: { path: file } });
    one.info('one');
    two.info('two');
    await one.close();
    two.info('three');
    await two.close();
    one.info('after close');
    await one.flush();
    assert.equal(withoutTimestamps(fs.readFileSync(file, 'utf8')), '[INFO] one\n[INFO] two\n[INFO] three\n[INFO] after close\n');
  });

  it('doesn\'t leak file descriptors when writing after close()', async () => {
    const file = path.join(temp.dir, 'reopen.log');
    const before = openFiles();
    for (let i = 0; i < 20; i++) {
      const logger = new Chalk({ console: false, file });
      await logger.close();
      logger.info(`late ${i}`);
    }
    assert.equal(openFiles(), before);
    assert.equal(withoutTimestamps(fs.readFileSync(file, 'utf8')).split('\n').length, 21);
  });

  it('writes what\'s buffered when the process crashes', () => {
    const file = path.join(temp.dir, 'crash.log');
    runScript(`
      const logger = new chalk.Chalk({ console: false, file: ${JSON.stringify(file)} });
      logger.error('last words');
      throw new Error('crash');
    `);
    assert.equal(withoutTimestamps(fs.readFileSync(file, 'utf8')), '[ERROR] last words\n');
  });

  it('starts a new file at maxSize, and keeps maxFiles old ones', async () => {
    const dir = path.join(temp.dir, 'rotate');
    const file = path.join(dir, 'bot.log');
    const logger = new Chalk({ console: false, file: { path: file, maxSize: 1000, maxFiles: 2 } });
    for (let i = 0; i < 100; i++) {
      logger.info(`line ${i}`);
      await logger.flush();
    }
    await logger.close();

    const files = ['bot.log.2', 'bot.log.1', 'bot.log'];
    assert.deepEqual(fs.readdirSync(dir).sort(), [...files].sort());
    for (const name of files) assert.ok(fs.statSync(path.join(dir, name)).size <= 1000);
    const numbers = files.flatMap(name => Array.from(fs.readFileSync(path.join(dir, name), 'utf8').matchAll(/line (\d+)/g), match => Number(match[1])));
    assert.deepEqual(numbers, Array.from({ length: numbers.length }, (_, i) => 100 - numbers.length + i));
  });

  it('keeps no old files with maxFiles: 0, and never starts a new one with maxSize: Infinity', async () => {
    for (const [name, options, lines] of [['none', { maxSize: 100, maxFiles: 0 }, 1], ['endless', { maxSize: Infinity }, 5]]) {
      const dir = path.join(temp.dir, name);
      const logger = new Chalk({ console: false, file: { path: path.join(dir, 'bot.log'), ...options } });
      for (let i = 0; i < 5; i++) {
        logger.info('x'.repeat(60));
        await logger.flush();
      }
      await logger.close();
      assert.deepEqual(fs.readdirSync(dir), ['bot.log']);
      assert.equal(fs.readFileSync(path.join(dir, 'bot.log'), 'utf8').trim().split('\n').length, lines);
    }
  });

  it('loses nothing when several processes fill the same file', async () => {
    const dir = path.join(temp.dir, 'processes');
    const file = path.join(dir, 'bot.log');
    const start = Date.now() + 700;
    const code = `
      import { Chalk } from ${JSON.stringify(BUILD)};
      const logger = new Chalk({ console: false, file: { path: ${JSON.stringify(file)}, maxSize: 5000, maxFiles: 500 } });
      await new Promise(resolve => setTimeout(resolve, ${start} - Date.now()));
      for (let i = 0; i < 1000; i++) { logger.info(process.argv[1] + ' line ' + i); await logger.flush(); }
    `;
    const run = (id) => new Promise((resolve) => {
      execFile(process.execPath, ['--input-type=module', '-e', code, id], (error, stdout, stderr) => resolve(String(error ?? '') + stderr));
    });
    assert.deepEqual(await Promise.all(['a', 'b', 'c', 'd'].map(run)), ['', '', '', '']);

    const files = fs.readdirSync(dir);
    assert.ok(files.length > 3);
    assert.ok(!files.includes('bot.log.lock'));
    const lines = files.flatMap(name => fs.readFileSync(path.join(dir, name), 'utf8').trim().split('\n'));
    assert.equal(new Set(lines.map(line => line.split('[INFO] ')[1])).size, 4000);
  });

  it('keeps logging when a new file can\'t be started', async () => {
    const file = path.join(temp.dir, 'blocked/bot.log');
    const logger = new Chalk({ console: false, file: { path: file, maxSize: 60, maxFiles: 1 } });
    fs.mkdirSync(`${file}.1/taken`, { recursive: true });
    const warnings = await captureWarnings(async () => {
      for (let i = 0; i < 5; i++) {
        logger.info(`line ${i}`);
        await logger.flush();
      }
    });
    await logger.close();
    assert.deepEqual(warnings.map(warning => warning.code), ['CHALK_FILE_ROTATE']);
    assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 5);
  });

  it('fails when the logger is created, if the file can\'t be opened', () => {
    const blocker = path.join(temp.dir, 'not-a-folder');
    fs.writeFileSync(blocker, '');
    assert.throws(() => new Chalk({ console: false, file: path.join(blocker, 'bot.log') }), { code: /^(EEXIST|ENOTDIR)$/ });
    assert.throws(() => new Chalk({ file: { path: '' } }), { code: 'InvalidOption' });
    for (const limit of [{ maxSize: 0 }, { maxSize: NaN }, { maxSize: '20mb' }, { maxFiles: -1 }, { maxFiles: 1.5 }]) {
      assert.throws(() => new Chalk({ file: { path: path.join(temp.dir, 'x.log'), ...limit } }), { code: 'InvalidOption', message: /"file\.max/ });
    }
  });
});
