import { Warnings, WriteBuffer } from '../utils/output';
import { describeError } from '../utils/serialize';
import type { OutputStream } from '../types';


export type Writable = OutputStream & { writableLength?: number; write(chunk: string, callback?: () => void): unknown };

const closedWarnings = new Warnings();


export class StreamOutput {
  static #outputs = new WeakMap<OutputStream, StreamOutput>();

  static open(stream: Writable): StreamOutput {
    let output = StreamOutput.#outputs.get(stream);
    if (!output) StreamOutput.#outputs.set(stream, output = new StreamOutput(stream));
    output.#users++;
    return output;
  }

  static writeNow(stream: Writable, line: string) {
    const output = StreamOutput.#outputs.get(stream);
    if (output) {
      output.push(line);
      output.flushSync();
    } else {
      write(stream, line, closedWarnings);
    }
  }

  #users = 0;
  readonly #stream: Writable;
  readonly #buffer?: WriteBuffer;
  readonly #warnings = new Warnings();

  private constructor(stream: Writable) {
    this.#stream = stream;
    if (!stream.isTTY) this.#buffer = new WriteBuffer((data) => write(stream, data, this.#warnings));
  }

  push(line: string) {
    if (this.#buffer) this.#buffer.push(line);
    else write(this.#stream, line, this.#warnings);
  }

  flushSync() {
    this.#buffer?.flushSync();
  }

  release() {
    this.flushSync();
    if (--this.#users > 0) return;
    StreamOutput.#outputs.delete(this.#stream);
  }
}

function write(stream: Writable, data: string, warnings: Warnings) {
  try {
    stream.write(data);
  } catch (error) {
    warnings.warn('CHALK_CONSOLE_WRITE', `Couldn't write logs to the console: ${describeError(error)}`);
  }
}
