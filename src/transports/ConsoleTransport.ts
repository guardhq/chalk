import type { ChalkLevel, LogFormat, LogRecord, OutputStream, TimestampOption, Transport } from '../types';
import { resolveColorLevel, type ColorLevel } from '../utils/colors';
import { PrettyFormatter } from '../formatters/PrettyFormatter';
import { createTimestampFormatter } from '../utils/timestamps';
import { StreamOutput, type Writable } from './StreamOutput';
import { JsonFormatter } from '../formatters/JsonFormatter';
import { toSeverity, validateFormat } from '../core/Levels';
import { ChalkError } from '../core/ChalkError';
import type { Entry } from '../core/Entry';


export interface ConsoleTransportOptions {
  /** Where to write. Defaults to `process.stdout`. */
  stream?: OutputStream;
  /** Lowest level written. */
  level?: ChalkLevel;
  /** `pretty` (default) or `json`. */
  format?: LogFormat;
  /** Colors in pretty output. Defaults to whatever the stream supports. */
  colors?: boolean;
  /** Timestamps in pretty output. Takes a format function, or `false` to turn them off. */
  timestamps?: TimestampOption;
}


export class ConsoleTransport implements Transport {
  readonly level?: ChalkLevel;
  readonly colors: ColorLevel;
  readonly #stream: Writable;
  readonly #formatter: PrettyFormatter | JsonFormatter;
  #output?: StreamOutput;

  constructor(options: ConsoleTransportOptions = {}) {
    if (options.level !== undefined) toSeverity(options.level, 'console.level');
    const stream = options.stream ?? process.stdout;
    if (typeof stream?.write !== 'function') throw new ChalkError('InvalidOption', 'console.stream', 'a stream with a write() method', stream);
    validateFormat(options.format, 'format');
    if (options.colors !== undefined && typeof options.colors !== 'boolean') {
      throw new ChalkError('InvalidOption', 'colors', 'a boolean', options.colors);
    }

    this.level = options.level;
    this.#stream = stream as Writable;
    const json = options.format === 'json';
    this.colors = json ? 0 : resolveColorLevel(options.colors, stream);
    this.#formatter = json
      ? new JsonFormatter()
      : new PrettyFormatter({ colors: this.colors, timestamp: createTimestampFormatter(options.timestamps) });
    this.#output = StreamOutput.open(this.#stream);
  }

  write(record: LogRecord): void {
    const line = this.#formatter.format(record as Entry);
    if (this.#output) this.#output.push(line);
    else StreamOutput.writeNow(this.#stream, line);
  }

  flushSync(): void {
    this.#output?.flushSync();
  }

  async flush(): Promise<void> {
    this.#output?.flushSync();
    if (this.#stream.writableLength) await new Promise<void>(resolve => this.#stream.write('', resolve));
  }

  async close(): Promise<void> {
    await this.flush();
    this.#output?.release();
    this.#output = undefined;
  }
}
