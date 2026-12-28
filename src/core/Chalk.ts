import type { ChalkLevel, ChalkOptions, ColorInput, Fields, LogType } from '../types';
import { LevelNode, toLevel, toSeverity } from './Levels';
import { isPlainObject } from '../utils/serialize';
import { ChalkError } from './ChalkError';
import { paint } from '../utils/colors';
import { Entry, Scope } from './Entry';
import { inspect } from 'node:util';
import { Core } from './Core';


class Derived {
  constructor(readonly core: Core, readonly scope: Scope, readonly parentLevel: LevelNode) {}
}


export class Chalk {
  readonly #core: Core;
  readonly #scope: Scope;
  readonly #level: LevelNode;

  constructor(options: ChalkOptions = {}) {
    if (options instanceof Derived) {
      this.#core = options.core;
      this.#scope = options.scope;
      this.#level = new LevelNode(options.parentLevel, options.core.floor);
      return;
    }

    if (typeof options !== 'object' || options === null) throw new ChalkError('InvalidOption', 'options', 'an object', options);
    if (options.labels !== undefined && !isPlainObject(options.labels)) throw new ChalkError('InvalidOption', 'labels', 'an object of labels', options.labels);
    if (options.fields !== undefined && !isPlainObject(options.fields)) throw new ChalkError('InvalidOption', 'fields', 'an object', options.fields);

    const severity = toSeverity(options.level ?? 'info', 'level');
    this.#scope = Scope.create(options.labels, options.fields);
    this.#core = new Core(options);
    this.#level = new LevelNode(undefined, this.#core.floor, severity);
  }


  /** The lowest level this logger logs. */
  get level(): ChalkLevel {
    return toLevel(this.#level.severity);
  }

  set level(level: ChalkLevel) {
    this.#level.set(toSeverity(level, 'level'));
  }


  trace(...args: unknown[]): void {
    if (this.#level.gate <= 10) this.#log('trace', 10, args);
  }

  debug(...args: unknown[]): void {
    if (this.#level.gate <= 20) this.#log('debug', 20, args);
  }

  info(...args: unknown[]): void {
    if (this.#level.gate <= 30) this.#log('info', 30, args);
  }

  success(...args: unknown[]): void {
    if (this.#level.gate <= 30) this.#log('success', 30, args);
  }

  log(...args: unknown[]): void {
    if (this.#level.gate <= 30) this.#log('log', 30, args);
  }

  warn(...args: unknown[]): void {
    if (this.#level.gate <= 40) this.#log('warn', 40, args);
  }

  error(...args: unknown[]): void {
    if (this.#level.gate <= 50) this.#log('error', 50, args);
  }

  fatal(...args: unknown[]): void {
    if (this.#level.gate <= 60) this.#log('fatal', 60, args);
  }


  /**
   * Returns a logger that adds labels to every line.
   * ```ts
   * const redis = logger.scope('redis', 'violet');
   * const shard = logger.scope({ cluster_1: 'purple', shard_4: true, client: false }); // `false` removes a label
   * ```
   */
  scope(name: string, color?: ColorInput | true): this;
  scope(labels: Record<string, ColorInput | boolean>): this;
  scope(labels: string | Record<string, ColorInput | boolean>, color?: ColorInput | true): this {
    if (typeof labels === 'string') {
      if (!labels) throw new ChalkError('InvalidOption', 'scope', 'a label name or an object of labels', labels);
      return this.#derive(this.#scope.withLabels({ [labels]: color ?? true }, 'scope'));
    }
    if (!isPlainObject(labels)) throw new ChalkError('InvalidOption', 'scope', 'a label name or an object of labels', labels);
    return this.#derive(this.#scope.withLabels(labels, 'scope'));
  }

  /**
   * Returns a logger that adds fields to every record.
   * ```ts
   * const log = logger.child({ guildId: guild.id, shard: guild.shardId });
   * ```
   */
  child(fields: Fields): this {
    if (!isPlainObject(fields)) throw new ChalkError('InvalidOption', 'fields', 'an object', fields);
    return this.#derive(this.#scope.withFields(fields));
  }


  /** Resolves once everything logged so far has been delivered. */
  flush(): Promise<void> {
    return this.#core.flush();
  }

  /** Flushes, then closes log files and stops timers. */
  close(): Promise<void> {
    return this.#core.close();
  }


  /** Colors text if the console is colored. Takes a color name or a hex code. */
  color(color: ColorInput, ...content: unknown[]): string {
    return this.#paint(color, false, content);
  }

  /** Same as `color()`, but bold. */
  bcolor(color: ColorInput, ...content: unknown[]): string {
    return this.#paint(color, true, content);
  }

  red(...content: unknown[]): string { return this.#paint('red', false, content); }
  orange(...content: unknown[]): string { return this.#paint('orange', false, content); }
  yellow(...content: unknown[]): string { return this.#paint('yellow', false, content); }
  green(...content: unknown[]): string { return this.#paint('green', false, content); }
  cyan(...content: unknown[]): string { return this.#paint('cyan', false, content); }
  blue(...content: unknown[]): string { return this.#paint('blue', false, content); }
  purple(...content: unknown[]): string { return this.#paint('purple', false, content); }
  violet(...content: unknown[]): string { return this.#paint('violet', false, content); }
  sky(...content: unknown[]): string { return this.#paint('sky', false, content); }
  pink(...content: unknown[]): string { return this.#paint('pink', false, content); }
  peach(...content: unknown[]): string { return this.#paint('peach', false, content); }
  grey(...content: unknown[]): string { return this.#paint('grey', false, content); }

  bRed(...content: unknown[]): string { return this.#paint('red', true, content); }
  bOrange(...content: unknown[]): string { return this.#paint('orange', true, content); }
  bYellow(...content: unknown[]): string { return this.#paint('yellow', true, content); }
  bGreen(...content: unknown[]): string { return this.#paint('green', true, content); }
  bCyan(...content: unknown[]): string { return this.#paint('cyan', true, content); }
  bBlue(...content: unknown[]): string { return this.#paint('blue', true, content); }
  bPurple(...content: unknown[]): string { return this.#paint('purple', true, content); }
  bViolet(...content: unknown[]): string { return this.#paint('violet', true, content); }
  bSky(...content: unknown[]): string { return this.#paint('sky', true, content); }
  bPink(...content: unknown[]): string { return this.#paint('pink', true, content); }
  bPeach(...content: unknown[]): string { return this.#paint('peach', true, content); }
  bGrey(...content: unknown[]): string { return this.#paint('grey', true, content); }


  #log(type: LogType, severity: number, args: unknown[]): void {
    const entry = new Entry(type, severity, Date.now(), args, this.#scope);
    const { sinks } = this.#core;
    for (let i = 0; i < sinks.length; i++) {
      const sink = sinks[i];
      if (severity < sink.min) continue;
      try {
        sink.transport.write(entry);
      } catch (error) {
        this.#core.transportFailed(sink.transport, error);
      }
    }
    if (severity >= 60) this.#core.flushSync();
  }

  #paint(color: ColorInput, bold: boolean, content: unknown[]): string {
    const text = join(content);
    return this.#core.colors === 0 ? text : paint(text, this.#core.style(color, bold));
  }

  #derive(scope: Scope): this {
    // Skips the constructors of subclasses, as they may need arguments, and copies what they set
    const logger = Reflect.construct(Chalk, [new Derived(this.#core, scope, this.#level)], this.constructor) as this;
    return Object.assign(logger, this);
  }
}


function join(content: unknown[]): string {
  if (content.length === 1 && typeof content[0] === 'string') return content[0];
  return content.map(value => (typeof value === 'string' ? value : inspect(value))).join(' ');
}
