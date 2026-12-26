import { flushBeforeExit, flushOnExit, stopFlushingOnExit, Warnings } from '../utils/output';
import type { ChalkLevel, DedupeOptions, LogRecord, Transport } from '../types';
import { describeError } from '../utils/serialize';
import { ChalkError } from '../core/ChalkError';
import { LevelSeverity } from '../core/Levels';
import { Entry } from '../core/Entry';


export type DedupeTransportOptions = DedupeOptions;

interface Repeat {
  record: LogRecord;
  count: number;
  since: number;
  until: number;
  windowMs: number;
}

const SWEEP_INTERVAL = 5_000;
const MAX_DETAIL = 300;


/**
 * Wraps a transport so the same warning or error isn't written over and over. The first one is written right away.
 * Repeats are counted, then written as one "repeated 40 times" line. The logger's `dedupe` option does this for you.
 * ```ts
 * new DedupeTransport(new FileTransport({ path: './logs/bot.log' }));
 * ```
 */
export class DedupeTransport implements Transport {
  readonly level?: ChalkLevel;
  readonly #inner: Transport;
  readonly #windowMs: number;
  readonly #maxWindowMs: number;
  readonly #maxKeys: number;
  readonly #repeats = new Map<string, Repeat>();
  readonly #warnings = new Warnings();
  #timer?: NodeJS.Timeout;

  constructor(inner: Transport, options: DedupeTransportOptions = {}) {
    if (typeof inner?.write !== 'function') throw new ChalkError('InvalidOption', 'dedupe.transport', 'a transport with a write(record) method', inner);
    this.level = inner.level;
    this.#inner = inner;
    this.#windowMs = positive(options.windowMs ?? 60_000, 'windowMs');
    this.#maxWindowMs = Math.max(positive(options.maxWindowMs ?? 30 * 60_000, 'maxWindowMs'), this.#windowMs);
    this.#maxKeys = positive(options.maxKeys ?? 500, 'maxKeys');
  }

  write(record: LogRecord): void {
    if (record.severity >= LevelSeverity.fatal) this.#writeRepeats();
    if (record.severity < LevelSeverity.warn || record.severity >= LevelSeverity.fatal) return this.#inner.write(record);

    const now = Date.now();
    const key = keyOf(record);
    const repeat = this.#repeats.get(key);
    if (repeat && (now < repeat.until || this.#settle(key, repeat, now))) {
      repeat.count++;
      repeat.record = record;
      return;
    }

    if (this.#repeats.size < this.#maxKeys) {
      this.#repeats.set(key, { record, count: 0, since: now, until: now + this.#windowMs, windowMs: this.#windowMs });
      flushOnExit(this);
      flushBeforeExit(this);
      this.#timer ??= setInterval(() => this.#sweep(), SWEEP_INTERVAL).unref();
    }
    this.#inner.write(record);
  }

  flushSync(): void {
    this.#writeRepeats();
    this.#inner.flushSync?.();
  }

  async flush(): Promise<void> {
    this.#writeRepeats();
    await this.#inner.flush?.();
  }

  async close(): Promise<void> {
    this.#writeRepeats();
    this.#repeats.clear();
    this.#stop();
    await this.#inner.close?.();
  }

  #sweep() {
    const now = Date.now();
    for (const [key, repeat] of this.#repeats) {
      if (now >= repeat.until) this.#settle(key, repeat, now);
    }
    if (this.#repeats.size === 0) this.#stop();
  }

  #settle(key: string, repeat: Repeat, now: number): boolean {
    if (repeat.count === 0) {
      this.#repeats.delete(key);
      return false;
    }
    this.#summarize(repeat, now);
    repeat.windowMs = Math.min(repeat.windowMs * 2, this.#maxWindowMs);
    repeat.until = now + repeat.windowMs;
    return true;
  }

  #writeRepeats() {
    const now = Date.now();
    for (const repeat of this.#repeats.values()) {
      if (repeat.count > 0) this.#summarize(repeat, now);
    }
  }

  #summarize(repeat: Repeat, now: number) {
    const { record, count, since } = repeat;
    repeat.count = 0;
    repeat.since = now;
    const text = `${describe(record)} (repeated ${count} ${count === 1 ? 'time' : 'times'} in ${formatSpan(now - since)})`;
    try {
      this.#inner.write(new Entry(record.type, record.severity, now, [text], (record as Entry).scope));
    } catch (error) {
      this.#warnings.warn('CHALK_TRANSPORT_FAILED', `A transport threw while writing repeated logs: ${describeError(error)}`);
    }
  }

  #stop() {
    clearInterval(this.#timer);
    this.#timer = undefined;
    stopFlushingOnExit(this);
  }
}


function positive(value: unknown, name: string): number {
  if (typeof value !== 'number' || !(value > 0)) throw new ChalkError('InvalidOption', `dedupe.${name}`, 'a positive number', value);
  return value;
}

function keyOf({ severity, labels, message, error }: LogRecord): string {
  return `${severity}|${labels.join(',')}|${message}|${error ? `${error.name}: ${error.message}` : ''}`;
}

function describe({ message, error }: LogRecord): string {
  if (!error || message.includes(error.message)) return message;
  const detail = `${error.name}: ${String(error.message).replace(/\s+/g, ' ').trim()}`;
  return `${message} ${detail.length > MAX_DETAIL ? `${detail.slice(0, MAX_DETAIL - 1)}…` : detail}`.trim();
}

function formatSpan(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 6) / 10}h`;
}
