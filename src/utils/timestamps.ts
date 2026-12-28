import type { TimestampOption } from '../types';
import { ChalkError } from '../core/ChalkError';


export type TimestampFormatter = (time: number) => string;

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const MILLISECONDS = Array.from({ length: 1000 }, (_, ms) => `${ms}`.padStart(3, '0'));

const localPrefix = (date: Date) =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}.`;


export function createTimestampFormatter(option: TimestampOption | undefined): TimestampFormatter | undefined {
  if (option === false) return undefined;
  if (typeof option === 'function') return cacheCustom(option);
  if (option === undefined || option === true) return cachePrefix(localPrefix);
  throw new ChalkError('InvalidOption', 'timestamps', 'a boolean or a function', option);
}

export function isoFormatter(): TimestampFormatter {
  return cachePrefix(date => date.toISOString().slice(0, 20), 'Z');
}

function cachePrefix(format: (date: Date) => string, suffix = ''): TimestampFormatter {
  let second = NaN;
  let prefix = '';
  return (time) => {
    const current = Math.floor(time / 1000);
    if (current !== second) {
      second = current;
      prefix = format(new Date(time));
    }
    return prefix + MILLISECONDS[time - current * 1000] + suffix;
  };
}

function cacheCustom(format: (date: Date) => string): TimestampFormatter {
  let last = NaN;
  let cached = '';
  return (time) => {
    if (time !== last) {
      last = time;
      try {
        cached = String(format(new Date(time)));
      } catch {
        cached = new Date(time).toISOString();
      }
    }
    return cached;
  };
}
