// A test support file (not a test): a log stream that keeps the lines of a pino logger.
import { Writable } from 'node:stream';

export type LogLine = Record<string, unknown>;

export class LogCapture extends Writable {
  readonly lines: string[] = [];

  override _write(chunk: Buffer, _encoding: string, done: () => void): void {
    this.lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    done();
  }

  get text(): string {
    return this.lines.join('\n');
  }

  // Each line as an object (pino writes 1 JSON object on each line).
  parsed(): LogLine[] {
    return this.lines.map((line) => JSON.parse(line) as LogLine);
  }
}
