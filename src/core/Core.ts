import type { ChalkOptions, ColorInput, DedupeOptions, FileOptions, Transport, WebhookOptions } from '../types';
import { createStyle, NO_STYLE, parseColor, type ColorLevel, type Style } from '../utils/colors';
import { ConsoleTransport } from '../transports/ConsoleTransport';
import { WebhookTransport } from '../transports/WebhookTransport';
import { DedupeTransport } from '../transports/DedupeTransport';
import { FileTransport } from '../transports/FileTransport';
import { describeError } from '../utils/serialize';
import { ChalkError } from './ChalkError';
import { toSeverity } from './Levels';


export interface Sink {
  readonly transport: Transport;
  readonly min: number;
}


export class Core {
  readonly sinks: readonly Sink[];
  readonly floor: number;
  readonly colors: ColorLevel;
  readonly #styles = new Map<string, Style>();
  readonly #failed = new WeakSet<Transport>();

  constructor(options: ChalkOptions) {
    let sinks: Sink[] = [];
    try {
      const output = createConsole(options);
      if (output) sinks.push(toSink(output));
      if (options.file) sinks.push(toSink(createFile(options.file, options)));
      if (options.webhook) sinks.push(toSink(createWebhook(options.webhook)));
      if (options.dedupe) sinks = sinks.map(({ transport }) => toSink(createDedupe(transport, options.dedupe)));
      sinks.push(...customSinks(options.transports));
      this.colors = output?.colors ?? 0;
    } catch (error) {
      for (const { transport } of sinks) void transport.close?.();
      throw error;
    }
    this.sinks = sinks;
    this.floor = Math.min(...sinks.map(sink => sink.min));
  }

  style(color: ColorInput, bold: boolean): Style {
    if (this.colors === 0) return NO_STYLE;
    const key = `${bold ? 'b:' : ''}${color}`;
    let style = this.#styles.get(key);
    if (!style) {
      style = createStyle(parseColor(color), this.colors, { bold });
      if (this.#styles.size < 512) this.#styles.set(key, style);
    }
    return style;
  }

  transportFailed(transport: Transport, error: unknown) {
    if (this.#failed.has(transport)) return;
    this.#failed.add(transport);
    const name = typeof transport.constructor === 'function' && transport.constructor !== Object ? transport.constructor.name : 'A transport';
    process.emitWarning(`${name} threw while writing a record: ${describeError(error)}`, { type: 'ChalkWarning', code: 'CHALK_TRANSPORT_FAILED' });
  }

  flushSync() {
    for (const { transport } of this.sinks) {
      try {
        transport.flushSync?.();
      } catch (error) {
        this.transportFailed(transport, error);
      }
    }
  }

  flush(): Promise<void> {
    return this.#settle(transport => transport.flush?.());
  }

  close(): Promise<void> {
    return this.#settle(transport => transport.close?.());
  }

  async #settle(action: (transport: Transport) => Promise<void> | undefined) {
    const results = await Promise.allSettled(this.sinks.map(({ transport }) => Promise.resolve().then(() => action(transport))));
    results.forEach((result, i) => {
      if (result.status === 'rejected') this.transportFailed(this.sinks[i].transport, result.reason);
    });
  }
}


function createConsole({ console: option = true, format, colors, timestamps }: ChalkOptions): ConsoleTransport | undefined {
  if (option === false) return undefined;
  if (option !== true && (typeof option !== 'object' || option === null)) throw new ChalkError('InvalidOption', 'console', 'a boolean or console options', option);
  return new ConsoleTransport({ ...(option === true ? {} : option), format, colors, timestamps });
}

function createFile(file: string | FileOptions, { timestamps }: ChalkOptions): FileTransport {
  return new FileTransport({ timestamps, ...(typeof file === 'string' ? { path: file } : file) });
}

function createWebhook(webhook: string | URL | WebhookOptions): WebhookTransport {
  return new WebhookTransport(typeof webhook === 'string' || webhook instanceof URL ? { url: webhook } : webhook);
}

function createDedupe(transport: Transport, option: unknown): DedupeTransport {
  if (option !== true && typeof option !== 'object') throw new ChalkError('InvalidOption', 'dedupe', 'a boolean or dedupe options', option);
  return new DedupeTransport(transport, option === true ? {} : option as DedupeOptions);
}

function customSinks(transports: unknown = []): Sink[] {
  if (!Array.isArray(transports)) throw new ChalkError('InvalidOption', 'transports', 'an array of transports', transports);
  return transports.map((transport: Transport, index) => {
    if (typeof transport?.write !== 'function') throw new ChalkError('InvalidTransport', index);
    return toSink(transport, `transports[${index}].level`);
  });
}

function toSink(transport: Transport, levelName = 'level'): Sink {
  return { transport, min: transport.level === undefined ? 0 : toSeverity(transport.level, levelName) };
}
