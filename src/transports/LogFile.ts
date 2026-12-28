import { Warnings, WriteBuffer } from '../utils/output';
import { describeError } from '../utils/serialize';
import path from 'node:path';
import fs from 'node:fs';


interface Limits {
  readonly maxSize: number;
  readonly maxFiles: number;
}

const DISK_CHECK_INTERVAL = 1000;
const LOCK_TIMEOUT = 10_000;
const closedWarnings = new Warnings();


export class LogFile {
  static #open = new Map<string, LogFile>();

  static open(filepath: string, limits: Limits): LogFile {
    let file = LogFile.#open.get(filepath);
    if (!file) LogFile.#open.set(filepath, file = new LogFile(filepath, limits));
    file.#users++;
    return file;
  }

  static writeNow(filepath: string, line: string) {
    const file = LogFile.#open.get(filepath);
    if (file) {
      file.push(line);
      file.flushSync();
      return;
    }
    try {
      fs.appendFileSync(filepath, line);
    } catch (error) {
      closedWarnings.warn('CHALK_FILE_WRITE', `Couldn't write logs to "${filepath}": ${describeError(error)}`);
    }
  }

  #fd!: number;
  #stats!: fs.Stats;
  #realPath = '';
  #size = 0;
  #nextDiskCheck = 0;
  #users = 0;
  readonly #buffer = new WriteBuffer((data) => this.#write(data));
  readonly #warnings = new Warnings();

  private constructor(readonly filepath: string, readonly limits: Limits) {
    this.#openFile();
  }

  #openFile() {
    fs.mkdirSync(path.dirname(this.filepath), { recursive: true });
    const previous = this.#fd as number | undefined;
    this.#fd = fs.openSync(this.filepath, 'a');
    if (previous !== undefined) fs.closeSync(previous);
    this.#stats = fs.fstatSync(this.#fd);
    this.#size = this.#stats.size;
    this.#realPath = fs.realpathSync(this.filepath);
  }

  #makeRoom(bytes: number) {
    if (!this.#stats.isFile()) return;
    const isFull = () => this.#size > 0 && this.#size + bytes > this.limits.maxSize;
    const now = Date.now();
    if (!isFull() && now < this.#nextDiskCheck) return;
    this.#nextDiskCheck = now + DISK_CHECK_INTERVAL;

    try {
      if (this.#isCurrentFile() && (!isFull() || !this.#moveOldFiles())) return;
      this.#openFile();
      this.#warnings.reset('CHALK_FILE_ROTATE');
    } catch (error) {
      this.#size = 0;
      this.#warnings.warn('CHALK_FILE_ROTATE', `Couldn't start a new log file at "${this.filepath}": ${describeError(error)}`);
    }
  }

  #isCurrentFile(): boolean {
    const current = fs.statSync(this.filepath, { throwIfNoEntry: false });
    if (!current || current.ino !== this.#stats.ino || current.dev !== this.#stats.dev) return false;
    this.#size = current.size;
    return true;
  }

  #moveOldFiles(): boolean {
    const file = this.#realPath;
    const lock = `${file}.lock`; // Two shards moving files at once would overwrite an old one
    try {
      fs.closeSync(fs.openSync(lock, 'wx'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const made = fs.statSync(lock, { throwIfNoEntry: false });
      if (made && Date.now() - made.mtimeMs > LOCK_TIMEOUT) fs.rmSync(lock, { force: true });
      return false;
    }

    try {
      if (!this.#isCurrentFile()) return true;
      const { maxFiles } = this.limits;
      for (let i = maxFiles - 1; i > 0; i--) {
        if (fs.existsSync(`${file}.${i}`)) fs.renameSync(`${file}.${i}`, `${file}.${i + 1}`);
      }
      if (maxFiles > 0) fs.renameSync(file, `${file}.1`);
      else fs.rmSync(file);
      return true;
    } finally {
      fs.rmSync(lock, { force: true });
    }
  }

  push(line: string) {
    this.#buffer.push(line);
  }

  flushSync() {
    this.#buffer.flushSync();
  }

  release() {
    this.flushSync();
    if (--this.#users > 0) return;
    LogFile.#open.delete(this.filepath);
    try {
      fs.closeSync(this.#fd);
    } catch {
      // Nothing left to close
    }
  }

  #write(data: string) {
    try {
      const bytes = Buffer.from(data);
      this.#makeRoom(bytes.length);
      this.#size += bytes.length;
      for (let offset = 0; offset < bytes.length;) offset += fs.writeSync(this.#fd, bytes, offset);
      this.#warnings.reset('CHALK_FILE_WRITE');
    } catch (error) {
      this.#warnings.warn('CHALK_FILE_WRITE', `Couldn't write logs to "${this.filepath}": ${describeError(error)}`);
    }
  }
}
