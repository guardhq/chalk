import { ColorPalette, LevelColors, toInteger } from '../utils/colors';
import { PrettyFormatter } from './PrettyFormatter';
import type { Entry } from '../core/Entry';
import type { LogType } from '../types';


export interface Embed {
  title: string;
  description: string;
  color: number;
  timestamp: string;
  footer?: { text: string };
}

const MAX_TITLE = 256;
const MAX_DESCRIPTION = 4096;
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

const EMOJIS: Record<LogType, string> = {
  trace: '🔍', debug: '🐛', info: 'ℹ️', success: '✅', log: '💬', warn: '⚠️', error: '❌', fatal: '💀',
};


export class EmbedFormatter {
  readonly #pretty = new PrettyFormatter({ colors: 0 });

  format(entry: Entry): Embed {
    const { type } = entry;
    const labels = entry.labels.map(label => `[${label.toUpperCase()}]`);
    if (type !== 'log') labels.push(`[${type.toUpperCase()}]`);
    return {
      title: truncate(`${EMOJIS[type]} ${labels.join(' ') || 'Log'}`, MAX_TITLE),
      description: codeBlock(this.#pretty.body(entry)),
      color: toInteger(ColorPalette[LevelColors[type]]),
      timestamp: new Date(entry.time).toISOString(),
    };
  }
}


function codeBlock(text: string): string {
  const safe = (text || ' ').replace(/`(?=`)/g, `\`${ZERO_WIDTH_SPACE}`);
  const room = MAX_DESCRIPTION - 8;
  return `\`\`\`\n${safe.length > room ? `${cut(safe, room - 15)}\n… (truncated)` : safe}\n\`\`\``;
}

function truncate(text: string, length: number): string {
  return text.length <= length ? text : `${cut(text, length - 1)}…`;
}

function cut(text: string, length: number): string {
  if (text.length <= length) return text;
  const code = text.charCodeAt(length - 1);
  return text.slice(0, code >= 0xD800 && code <= 0xDBFF ? length - 1 : length);
}
