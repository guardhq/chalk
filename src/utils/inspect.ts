import { inspect } from 'node:util';


const BREAK_LENGTH = 100;
const PLAIN_KEY = /^(?!(?:constructor|__proto__)$)[a-z_]\w*$/i;
const NEEDS_ESCAPE = /[\x00-\x1f'\\\x7f-\x9f\ud800-\udfff]/;


/** Gives the same text as Node's `inspect()`, but builds it here for the values logged most, which is much faster. */
export function inspectValue(value: unknown, colors: boolean, depth = 4): string {
  if (typeof value === 'object' && value !== null) {
    const text = inspectFlat(value, colors);
    if (text !== undefined) return text;
  } else {
    const text = inspectPrimitive(value);
    if (text !== undefined) return colorize(text, value, colors);
  }
  return inspect(value, { colors, depth, breakLength: BREAK_LENGTH });
}

function inspectFlat(object: object, colors: boolean): string | undefined {
  if (Object.getPrototypeOf(object) !== Object.prototype || Object.getOwnPropertySymbols(object).length > 0) return undefined;

  const keys = Object.keys(object);
  if (keys.length === 0) return '{}';
  let line = '';
  let width = 11 + 2 * keys.length; // How Node counts the braces and commas
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(object, key);
    if (!property || property.get || property.set || !PLAIN_KEY.test(key)) return undefined;
    const text = inspectPrimitive(property.value);
    if (text === undefined) return undefined;
    width += key.length + 2 + text.length;
    if (width > BREAK_LENGTH) return undefined;
    line += `${line ? ', ' : ''}${key}: ${colorize(text, property.value, colors)}`;
  }
  return `{ ${line} }`;
}

function inspectPrimitive(value: unknown): string | undefined {
  switch (typeof value) {
    case 'string': return value.length > BREAK_LENGTH || NEEDS_ESCAPE.test(value) ? undefined : `'${value}'`;
    case 'number': return Object.is(value, -0) ? '-0' : `${value}`;
    case 'bigint': return `${value}n`;
    case 'boolean': return value ? 'true' : 'false';
    case 'undefined': return 'undefined';
    default: return value === null ? 'null' : undefined;
  }
}

function colorize(text: string, value: unknown, colors: boolean): string {
  if (!colors) return text;
  if (value === null) return `\x1b[1m${text}\x1b[22m`;
  if (typeof value === 'string') return `\x1b[32m${text}\x1b[39m`;
  return value === undefined ? `\x1b[90m${text}\x1b[39m` : `\x1b[33m${text}\x1b[39m`;
}
