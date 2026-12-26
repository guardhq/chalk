import type { ChalkLevel, FileOptions, LogRecord, TimestampOption, Transport } from '../types';
import { PrettyFormatter } from '../formatters/PrettyFormatter';
import { createTimestampFormatter } from '../utils/timestamps';
import { toSeverity, validateFormat } from '../core/Levels';
import { JsonFormatter } from '../formatters/JsonFormatter';
import { ChalkError } from '../core/ChalkError';
import type { Entry } from '../core/Entry';
import { LogFile } from './LogFile';
import path from 'node:path';


export interface FileTransportOptions extends FileOptions {
  /** Timestamp format for pretty output. Files always have timestamps, so `false` means the default format. */
  timestamps?: TimestampOption;
}

const MAX_SIZE = 20 * 1024 * 1024;
const MAX_FILES = 4;


export class FileTransport implements Transport {
  readonly level?: ChalkLevel;
  readonly path: string;
  readonly #formatter: PrettyFormatter | JsonFormatter;
  #file?: LogFile;

  constructor(options: FileTransportOptions) {
    if (typeof options?.path !== 'string' || !options.path) throw new ChalkError('InvalidOption', 'file.path', 'a file path', options?.path);
    if (options.level !== undefined) toSeverity(options.level, 'file.level');
    validateFormat(options.format, 'file.format');
    const { maxSize = MAX_SIZE, maxFiles = MAX_FILES } = options;
    if (typeof maxSize !== 'number' || !(maxSize > 0)) throw new ChalkError('InvalidOption', 'file.maxSize', 'a number of bytes above 0', maxSize);
    if (!Number.isInteger(maxFiles) || maxFiles < 0) throw new ChalkError('InvalidOption', 'file.maxFiles', 'a whole number, 0 or more', maxFiles);

    this.level = options.level;
    this.path = path.resolve(options.path);
    this.#formatter = options.format === 'json'
      ? new JsonFormatter()
      : new PrettyFormatter({ colors: 0, timestamp: createTimestampFormatter(options.timestamps === false ? true : options.timestamps) });
    this.#file = LogFile.open(this.path, { maxSize, maxFiles });
  }

  write(record: LogRecord): void {
    const line = this.#formatter.format(record as Entry);
    if (this.#file) this.#file.push(line);
    else LogFile.writeNow(this.path, line);
  }

  flushSync(): void {
    this.#file?.flushSync();
  }

  async flush(): Promise<void> {
    this.#file?.flushSync();
  }

  async close(): Promise<void> {
    this.#file?.release();
    this.#file = undefined;
  }
}
