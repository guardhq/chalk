import { Chalk, ChalkError, ConsoleTransport, DedupeTransport, FileTransport, WebhookTransport } from '../../src';
import type { ChalkLevel, ColorInput, LogRecord, Transport } from '../../src';


type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const assert = <T extends true>() => {};


const logger = new Chalk({
  level: 'debug',
  format: 'pretty',
  colors: true,
  timestamps: (date) => date.toISOString(),
  labels: { client: 'orange', shard: true, custom: '#4ADE80' },
  fields: { app: 'guard' },
  console: { stream: process.stderr, level: 'info' },
  file: { path: './logs/bot.log', level: 'warn', format: 'json', maxSize: 1024, maxFiles: 2 },
  webhook: { url: 'https://discord.com/api/webhooks/1/token', level: 'error', username: 'Logs', interval: 1000 },
  dedupe: { windowMs: 1000 },
  transports: [new ConsoleTransport({ format: 'json' }), new FileTransport({ path: './a.log' }), new WebhookTransport({ url: 'https://x' })],
});
new Chalk();
new Chalk({ console: false, file: './bot.log', webhook: 'https://discord.com/api/webhooks/1/token', timestamps: false });
// @ts-expect-error not a level
new Chalk({ level: 'verbose' });
// @ts-expect-error not a format
new Chalk({ format: 'xml' });
// @ts-expect-error not a color
new Chalk({ labels: { client: 'blurple' } });
// @ts-expect-error v2's option names are gone
new Chalk({ logFile: './bot.log' });


logger.info('text', 1, { a: 1 }, new Error('x'), null, undefined);
assert<Equals<ReturnType<typeof logger.fatal>, void>>();
assert<Equals<typeof logger.level, ChalkLevel>>();
logger.level = 'silent';
// @ts-expect-error not a level
logger.level = 'loud';


class BotLogger extends Chalk {
  ready(tag: string) {
    this.log(this.bGreen('[READY]'), tag);
  }
}
const bot = new BotLogger();
bot.scope('client').ready('Guard#0001');
bot.scope({ shard_4: 'cyan', client: false }).child({ shard: 4 }).ready('Guard#0001');
assert<Equals<ReturnType<typeof bot.scope>, BotLogger>>();
// @ts-expect-error only the object form accepts `false`
bot.scope('client', false);


const colored: string = logger.red('a') + logger.bRed('a') + logger.color('sky', 'b') + logger.bcolor('#fff', 'c');
const color: ColorInput = 'violet';


const transport: Transport = {
  level: 'error',
  write(record: LogRecord) {
    assert<Equals<typeof record.level, 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal'>>();
    const text: string = record.message;
    const error: Error | undefined = record.error;
    const labels: readonly string[] = record.labels;
  },
};
new Chalk({ transports: [transport, new DedupeTransport(transport, { windowMs: 1000, maxWindowMs: 5000, maxKeys: 10 })] });
// @ts-expect-error needs a transport to wrap
new DedupeTransport();

const error = new ChalkError('InvalidLevel', 'level', 'x');
assert<Equals<typeof error.code, 'InvalidLevel'>>();
void logger.flush();
void logger.close();
