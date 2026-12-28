import { ColorPalette, createStyle, LevelColors, paint, stripColors, type ColorLevel, type Style } from '../utils/colors';
import { extraProperties, isError, isPlainObject, safeText, stringify } from '../utils/serialize';
import type { TimestampFormatter } from '../utils/timestamps';
import type { Entry, Scope } from '../core/Entry';
import { inspectValue } from '../utils/inspect';
import type { Fields, LogType } from '../types';


export interface PrettyFormatterOptions {
  colors: ColorLevel;
  timestamp?: TimestampFormatter;
}

interface ScopeParts {
  prefixes: Readonly<Record<LogType, string>>;
  fields: string;
}

const LEVEL_TYPES = ['trace', 'debug', 'info', 'success', 'warn', 'error', 'fatal'] as const;
const MAX_ERROR_DEPTH = 8;
const OUTSIDE_FRAME = /node_modules|\(node:|^at node:/;


export class PrettyFormatter {
  readonly #colors: ColorLevel;
  readonly #timestamp?: TimestampFormatter;
  readonly #timestampOpen: string;
  readonly #timestampClose: string;
  readonly #errorStyle: Style;
  readonly #dim: Style;

  constructor(options: PrettyFormatterOptions) {
    this.#colors = options.colors;
    this.#timestamp = options.timestamp;
    this.#dim = createStyle(undefined, this.#colors, { dim: true });
    this.#timestampOpen = `${this.#dim.open}[`;
    this.#timestampClose = `]${this.#dim.close} `;
    this.#errorStyle = createStyle(ColorPalette[LevelColors.error], this.#colors, { bold: true });
  }

  format(entry: Entry): string {
    const parts = entry.scope.cached(this, this.#buildScopeParts);
    const timestamp = this.#timestamp ? this.#timestampOpen + this.#timestamp(entry.time) + this.#timestampClose : '';
    return `${timestamp}${parts.prefixes[entry.type]}${this.body(entry)}\n`;
  }

  body(entry: Entry): string {
    let text: string;
    try {
      text = this.#body(entry.args, entry.scope.cached(this, this.#buildScopeParts).fields);
    } catch {
      text = entry.args.map(safeText).join(' ');
    }
    return this.#colors === 0 ? stripColors(text) : text;
  }

  #inspect(value: unknown, depth?: number): string {
    return inspectValue(value, this.#colors > 0, depth);
  }

  #body(args: readonly unknown[], fields: string): string {
    if (args.length === 1 && typeof args[0] === 'string') return args[0] + fields;

    let text = '';
    let errors: Error[] | undefined;
    for (const arg of args) {
      if (typeof arg === 'object' && !isPlainObject(arg) && isError(arg)) {
        (errors ??= []).push(arg);
        continue;
      }
      const part = typeof arg === 'string' ? arg : this.#inspect(arg);
      text = text ? `${text} ${part}` : part;
    }
    if (!errors) return text + fields;

    let details = '';
    const seen = new Set<unknown>();
    for (const [i, error] of errors.entries()) {
      if (i === 0 && !text) {
        seen.add(error);
        text = this.#errorHeader(error, '   ');
        details = this.#errorDetails(error, '', seen, 0);
      } else {
        details += this.#errorBlock(error, '', '', seen, 0);
      }
    }
    return text + fields + details;
  }


  #errorBlock(error: Error, indent: string, label: string, seen: Set<unknown>, depth: number, parentFrames?: readonly string[]): string {
    if (seen.has(error)) return `\n${indent}${paint('└─', this.#errorStyle)} ${label}[Circular]`;
    seen.add(error);
    const header = this.#errorHeader(error, `${indent}   `);
    return `\n${indent}${paint('└─', this.#errorStyle)} ${label}${header}${this.#errorDetails(error, indent, seen, depth, parentFrames)}`;
  }

  #errorHeader(error: Error, indent: string): string {
    const name = paint(String(error.name || 'Error'), this.#errorStyle);
    const message = String(error.message ?? '');
    return message ? `${name}: ${message.replaceAll('\n', `\n${indent}`)}` : name;
  }

  #errorDetails(error: Error, indent: string, seen: Set<unknown>, depth: number, parentFrames?: readonly string[]): string {
    const inner = `${indent}    `;
    let details = '';

    const extra = extraProperties(error);
    if (extra) details += `\n${inner}${this.#inspect(extra, 2).replaceAll('\n', `\n${inner}`)}`;

    const frames = stackFrames(error.stack);
    const shared = parentFrames ? sharedFrames(frames, parentFrames) : 0;
    for (let i = 0; i < frames.length - shared; i++) {
      const frame = frames[i];
      details += `\n${inner}${OUTSIDE_FRAME.test(frame) ? paint(frame, this.#dim) : frame}`;
    }
    if (shared > 0) details += `\n${inner}${paint(`… ${shared} more, as above`, this.#dim)}`;

    if (depth >= MAX_ERROR_DEPTH) return details;
    const nested = `${indent}   `;
    const { cause } = error;
    if (isError(cause)) details += this.#errorBlock(cause, nested, 'Caused by: ', seen, depth + 1, frames);
    else if (cause !== undefined) details += `\n${nested}${paint('└─', this.#errorStyle)} Caused by: ${this.#inspect(cause)}`;

    const errors = (error as { errors?: unknown }).errors;
    if (Array.isArray(errors)) {
      for (const member of errors) {
        details += isError(member)
          ? this.#errorBlock(member, nested, '', seen, depth + 1, frames)
          : `\n${nested}${paint('└─', this.#errorStyle)} ${this.#inspect(member)}`;
      }
    }
    return details;
  }


  #buildScopeParts = (scope: Scope): ScopeParts => {
    const labels = scope.labels.map(label => paint(`[${label.name.toUpperCase()}]`, createStyle(label.color, this.#colors, { bold: true })) + ' ').join('');
    const prefixes = { log: labels } as Record<LogType, string>;
    for (const type of LEVEL_TYPES) {
      const style = createStyle(ColorPalette[LevelColors[type]], this.#colors, { bold: type !== 'trace', dim: type === 'trace', inverse: type === 'fatal' });
      prefixes[type] = `${labels}${paint(`[${type.toUpperCase()}]`, style)} `;
    }
    return { prefixes, fields: scope.fields ? paint(formatFields(scope.fields), this.#dim) : '' };
  };
}


function stackFrames(stack: unknown): string[] {
  if (typeof stack !== 'string') return [];
  const frames: string[] = [];
  for (const line of stack.split('\n')) {
    const frame = line.trim();
    if (frame.startsWith('at ')) frames.push(frame);
  }
  return frames;
}

function sharedFrames(frames: readonly string[], parentFrames: readonly string[]): number {
  let shared = 0;
  while (
    shared < frames.length - 1 && shared < parentFrames.length
    && frames[frames.length - 1 - shared] === parentFrames[parentFrames.length - 1 - shared]
  ) shared++;
  return shared;
}

function formatFields(fields: Readonly<Fields>): string {
  let text = '';
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const formatted = typeof value === 'string' && /^[\w.:/@#-]+$/.test(value) ? value : stringify(value);
    text += ` ${key}=${formatted}`;
  }
  return text;
}
