import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeClockFile } from '../e2e/profile/clock-file';

const BEFORE = '2024-04-05T18:28:00.000Z';
const AFTER = '2024-04-05T18:31:00.000Z';

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'clock-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the test clock of the e2e tests', () => {
  it('TC-R1-13-100 a new time replaces the clock file, so that no reader sees an empty file', async () => {
    // An empty clock file gives the real time: a request in that moment ends the test session (401).
    const file = join(dir, 'clock');
    writeFileSync(file, BEFORE);
    const old = statSync(file, { bigint: true }).ino;
    await writeClockFile(file, AFTER);
    expect(readFileSync(file, 'utf8')).toBe(AFTER);
    // Another file took the name. A write in place keeps the file and empties it first.
    expect(statSync(file, { bigint: true }).ino).not.toBe(old);
    expect(readdirSync(dir)).toEqual(['clock']);
  });

  it('TC-R1-13-100 writes the first time when no clock file exists', async () => {
    const file = join(dir, 'clock');
    await writeClockFile(file, BEFORE);
    expect(readFileSync(file, 'utf8')).toBe(BEFORE);
    expect(readdirSync(dir)).toEqual(['clock']);
  });
});
