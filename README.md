# @guardhq/chalk
**A fast, colorful logger for Node.js apps and Discord bots, with pretty and JSON output.**

<div>
  <img src="https://readmebadges.netlify.app/badges/made-with-ts.svg" alt="Made with TypeScript" />
  <img src="https://readmebadges.netlify.app/badges/made-with-love.svg" alt="Made with love" />
</div>


## 📦 Installation
```bash
$ npm install @guardhq/chalk # via npm
$ yarn add @guardhq/chalk    # via yarn
$ pnpm add @guardhq/chalk    # via pnpm
```
Requires **Node.js 22.12 or newer**, and has no dependencies. Upgrading? See the [changelog](./CHANGELOG.md).


## 🪴 Getting Started
```ts
import { Chalk } from '@guardhq/chalk';

const logger = new Chalk({
  level: process.env.DEBUG ? 'debug' : 'info',
  labels: { client: 'orange' },
  file: './logs/bot.log',
  webhook: process.env.LOGS_WEBHOOK,
});

logger.info('Logged in as', client.user.tag);
logger.success('Serving 42 servers.');
logger.warn('High memory usage:', { heapMb: 512 });
logger.error('Failed to ban the member.', error);
```
Pass anything to a log method: text, objects, and errors, in any order. Errors are shown with their stack, cause, and extra properties.


## ☘️ Log Levels
| Method | Level (Value) | Description |
| :---: | :---: | --- |
| `fatal()` | `fatal` (60) | Errors the app can't recover from. Buffered console and file logs are written right away. |
| `error()` | `error` (50) | Errors that need attention, while the app keeps running. |
| `warn()` | `warn` (40) | Something unexpected, or a problem that may be coming. |
| `info()` | `info` (30) | What the app is doing (**default level**). |
| `success()` | `info` (30) | Something that went well, with a green badge. |
| `log()` | `info` (30) | Plain messages, without a level badge. |
| `debug()` | `debug` (20) | Details that help you find problems. |
| `trace()` | `trace` (10) | Every small step, for the hardest problems. |

A logger logs its own level and everything above it. Set `level: 'silent'` to turn logging off.

You can change the level while the app is running, for one logger and the scopes made from it:
```ts
logger.level = 'debug';
```


## 📘 Scopes and Fields
A scope is a logger with extra labels. It writes to the same places as the logger it's made from.
```ts
const redis = logger.scope('redis', 'violet');
const shard = logger.scope({ shard_4: 'cyan', client: false });

redis.warn('Connection lost');
// [CLIENT] [REDIS] [WARN] Connection lost

shard.info('Gateway connected');
// [SHARD_4] [INFO] Gateway connected
```

Use `child()` to add fields to every log instead:
```ts
const log = logger.child({ guildId: guild.id });
log.info('Member joined');
// [CLIENT] [INFO] Member joined guildId=800631529351938089
```
Fields are shown as `key=value` in pretty logs, and are their own keys in JSON.


## 🎐 JSON Logging
Set `format: 'json'` to write one JSON object per line, for log collectors like Loki, Datadog, and Better Stack.
```ts
const logger = new Chalk({
  format: process.env.NODE_ENV === 'production' ? 'json' : 'pretty',
});

logger.scope('client').child({ shard: 4 }).error(
  'Failed to ban the member.',
  { userId: '2' },
  error,
);
```

This is written as a single line. It's spread out here to make it easier to read:
```json
{
  "level": "error",
  "time": "2026-09-26T13:32:33.415Z",
  "scope": "client",
  "msg": "Failed to ban the member.",
  "shard": 4,
  "userId": "2",
  "err": {
    "type": "DiscordAPIError",
    "message": "Missing Permissions",
    "stack": "DiscordAPIError: Missing Permissions\n    at ...",
    "code": 50013,
    "status": 403
  }
}
```
Fields named like one of the line's own keys get an underscore, so `{ level: 5 }` becomes `"_level": 5`.


## 📁 File Logging
```ts
new Chalk({ file: './logs/bot.log' });

new Chalk({
  file: {
    path: './logs/bot.log',
    level: 'warn',
    format: 'json',
  },
});
```
The folder is created if it doesn't exist, and several loggers can write to the same file. Logs are written in small batches, and still make it to the file if the app crashes.

When a file reaches 20 MB, it's renamed to `bot.log.1` and a new one is started. The last 4 are kept, and you can change both limits:
```ts
new Chalk({
  file: { path: './logs/bot.log', maxSize: 50 * 1024 * 1024, maxFiles: 10 },
});
```
Set `maxSize: Infinity` to keep everything in one file. Shards can share a file too, as long as they use the same limits.


## 🔔 Discord Webhooks
```ts
new Chalk({ webhook: process.env.LOGS_WEBHOOK });

new Chalk({
  webhook: {
    url: 'https://discord.com/api/webhooks/...',
    level: 'error',
    username: 'Guard Logs',
    interval: 2000,
  },
});
```
Webhooks get `warn` and above unless you set a `level`. Logs are sent as colored embeds, up to 10 per message, and repeated lines are sent once with a count. Rate limits are respected, and a message is tried up to three times before it's dropped.

To post in a thread, add `?thread_id=123` to the URL.


## 🔁 Repeated Errors
Turn on `dedupe` to keep one error from filling your logs, like when the database is down.
```ts
const logger = new Chalk({ dedupe: true });

// [ERROR] Query failed. Error: connect ECONNREFUSED (repeated 412 times in 1m)
```
The first error is logged right away. Repeats are counted and logged as one line after a minute, and that wait doubles each time it keeps repeating, up to 30 minutes. This only applies to `warn` and `error`, and your own transports still get every log.

To change the limits, pass `{ windowMs, maxWindowMs, maxKeys }`. For a single transport, wrap it in a `DedupeTransport`:
```ts
new Chalk({ transports: [new DedupeTransport(sentry)] });
```


## 🧩 Custom Transports
Send logs anywhere else with your own transport, which is any object with a `write()` method:
```ts
import { Chalk, ConsoleTransport, type Transport } from '@guardhq/chalk';

const sentry: Transport = {
  level: 'error',
  write: (record) =>
    Sentry.captureException(
      record.error ?? new Error(record.message),
      { extra: record.fields },
    ),
};

const logger = new Chalk({
  level: 'debug',
  console: { level: 'info' },
  file: './logs/debug.log',
  transports: [
    sentry,
    new ConsoleTransport({
      stream: process.stderr,
      level: 'error',
      format: 'json',
    }),
  ],
});
```

A transport gets the logs at its own `level` and above, as long as the logger's level lets them through. Use `console: false` to turn the default console output off.
The built-in transports are `ConsoleTransport`, `FileTransport`, `WebhookTransport`, and `DedupeTransport`.


## 🎨 Colors and Timestamps
```ts
logger.red('text');
logger.bGreen('bold text');
logger.color('#4ADE80', 'hex');
logger.bcolor('#4ADE80', 'bold hex');
```

The colors are red, orange, yellow, green, cyan, blue, purple, violet, sky, pink, peach, and grey. Each has a method and a bold one, like `red()` and `bRed()`. Use `color()` or `bcolor()` for hex codes.

Colors adapt to what the terminal supports, and `NO_COLOR` and `FORCE_COLOR` are respected. Files, JSON logs, and webhooks never contain color codes.

```ts
new Chalk({ timestamps: true }); // The default, like 2026-09-26 19:02:33.412
new Chalk({ timestamps: false });

const format = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'Asia/Kolkata',
});

new Chalk({ timestamps: (date) => format.format(date) });
```

Timestamps use the local time zone, unless your own function doesn't. Files always have timestamps, and JSON logs always use UTC.


## 🚀 Shutting Down
Close the logger before the app exits, so everything that's pending is sent:
```ts
process.on('SIGTERM', async () => {
  logger.info('Shutting down...');
  await client.destroy();
  await logger.close();
  process.exit(0);
});
```
Use `await logger.flush()` to do the same without closing anything. Both wait up to five seconds for webhooks.


## ⚡ Speed
Time for each log, next to [Pino](https://github.com/pinojs/pino), one of the fastest loggers for Node.js:

| | Pino (JSON) | Chalk (JSON) | Chalk (pretty) |
| --- | :---: | :---: | :---: |
| A message | 85 ns | 85 ns | 58 ns |
| A message and an object | 268 ns | 237 ns | 308 ns |
| An error | 637 ns | 628 ns | 836 ns |
| A level that's off | 2 ns | 3 ns | 3 ns |
| JSON with an object, to a file | 955 ns | 372 ns | |

Measured on an Apple M4 with Node.js 24, writing to nowhere, so your terminal or disk adds to this. Run `pnpm bench` to try it yourself.


## 📋 Options
| Option | Default | Description |
| :---: | :---: | --- |
| `level` | `'info'` | Lowest level to log. |
| `format` | `'pretty'` | Console output format: `'pretty'` or `'json'`. |
| `colors` | Automatic | Turns colors in pretty console output on or off. |
| `timestamps` | `true` | Shows timestamps. Takes a format function, or `false` to turn them off. |
| `labels` |  | Labels shown on every line, and their colors. Use `true` for grey. |
| `fields` |  | Fields added to every log. |
| `console` | `true` | `false` turns the console off. Takes `{ stream, level }` too. |
| `file` |  | Path of a log file, or `{ path, level, format, maxSize, maxFiles }`. |
| `webhook` |  | Discord webhook URL, or `{ url, level, username, interval }`. |
| `dedupe` | `false` | `true` groups repeating errors. Takes `{ windowMs, maxWindowMs, maxKeys }` too. |
| `transports` | `[]` | Your own transports. |

An empty or `false` `file` or `webhook` is ignored, so you can pass environment variables directly.


## 🪴 Support
[![Discord](https://discordwidgets.vercel.app/widgets/invite/vamQMmYBNN?theme=dark)](https://discord.gg/invite/vamQMmYBNN)
