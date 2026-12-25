// Tests of the built entry file (dist/main.js) as a process (R1-108). The test measures how long
// the process takes to stop, so it runs in the timing run, alone (TC-R1-01-51).
import { fileURLToPath } from 'node:url';
import { startEntry } from '@prb/testing';
import { ADMIN, APP, MIGRATOR, RECORDER } from '@prb/test-world';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NEW_CODE, startRecorderWorld, type RecorderWorld } from '../recorder-world.js';

const mainJs = fileURLToPath(new URL('../../dist/main.js', import.meta.url));

let w: RecorderWorld;

beforeAll(async () => {
  w = await startRecorderWorld();
});

afterAll(async () => {
  await w.stop();
});

beforeEach(() => w.clean());

function base(): Record<string, string | undefined> {
  return {
    PATH: process.env.PATH,
    NODE_ENV: 'production',
    RECORDER_DATABASE_URL: w.pg.recorderUrl,
    RECORDER_RESERVED_DRIVE_CODES: '',
    LOG_LEVEL: 'info',
  };
}

type Entry = ReturnType<typeof startEntry>;

// The output has no password and no URL, and stdout has only JSON lines.
function linesOf(p: Entry): Record<string, unknown>[] {
  const all = p.stdout() + p.stderr();
  for (const { password } of [RECORDER, MIGRATOR, APP, ADMIN]) expect(all).not.toContain(password);
  expect(all).not.toContain('postgres:');
  expect(all).not.toContain(`${w.pg.host}:`);
  return p
    .stdout()
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

// Waits until the request is not queued: the process has claimed it.
async function claimed(id: string): Promise<void> {
  const end = Date.now() + 60_000;
  while ((await w.requestRow(id)).state === 'queued') {
    if (Date.now() > end) throw new Error('no claim after 60 s');
  }
}

// Waits until the process has its login checked: from then on it can take a request.
async function working(p: Entry): Promise<void> {
  await expect.poll(() => p.stdout(), { timeout: 60_000 }).toContain('recorder_no_reserved_codes');
}

async function stopped(p: Entry): Promise<void> {
  const from = Date.now();
  p.signal('SIGTERM');
  expect((await p.exited).code, p.stdout() + p.stderr()).toBe(0);
  expect(Date.now() - from).toBeLessThan(10_000);
}

describe('recorder main.js', () => {
  it('TC-R1-108-117 a bad start gives exit code 1, claims nothing and shows no secret', async () => {
    const id = await w.sent();
    const settings = 'Invalid or missing settings: ';
    const starts: [Record<string, string | undefined>, string][] = [
      [{ MIGRATION_DATABASE_URL: w.pg.migratorUrl }, `${settings}MIGRATION_DATABASE_URL\n`],
      [{ RECORDER_DATABASE_URL: undefined }, `${settings}RECORDER_DATABASE_URL\n`],
      [{ RECORDER_RESERVED_DRIVE_CODES: undefined }, `${settings}RECORDER_RESERVED_DRIVE_CODES\n`],
    ];
    for (const [change, stderr] of starts) {
      const p = startEntry(mainJs, { ...base(), ...change }, 20_000);
      expect((await p.exited).code).toBe(1);
      expect(p.stderr()).toBe(stderr);
      expect(linesOf(p)).toEqual([]);
    }
    const p = startEntry(mainJs, { ...base(), RECORDER_DATABASE_URL: w.pg.migratorUrl }, 20_000);
    expect((await p.exited).code).toBe(1);
    expect(p.stderr()).toBe('');
    expect(linesOf(p).map(({ event, code }) => [event, code])).toEqual([
      ['telemetry_disabled', undefined],
      ['recorder_stopped', 'not_record_login'],
    ]);
    expect(await w.requestRow(id)).toEqual({ state: 'queued', attempts: 0, result_code: null });
    expect(await w.versions()).toBe(0);
  });

  it('TC-R1-108-117 SIGTERM during a request: exit code 0, and the version is recorded 1 time', async () => {
    const id = await w.sent();
    const first = startEntry(mainJs, base());
    try {
      await claimed(id);
      await stopped(first);
      // An empty list of the reserved codes is valid and gives 1 warning line.
      expect(
        linesOf(first).filter(({ event }) => event === 'recorder_no_reserved_codes'),
      ).toHaveLength(1);
    } finally {
      await first.kill();
    }
    expect(['running', 'recorded']).toContain((await w.requestRow(id)).state);
    await w.dueAgain(id);
    const second = startEntry(mainJs, base());
    try {
      // The first process can have recorded the version in the 8 s of its stop: then this one finds
      // no request, so the test must not stop it before it works.
      await working(second);
      await expect
        .poll(async () => (await w.requestRow(id)).state, { timeout: 60_000 })
        .toBe('recorded');
      await stopped(second);
    } finally {
      await second.kill();
    }
    expect(await w.versions()).toBe(1);
  });

  it('TC-R1-108-117 (blocked) SIGTERM ends a run that waits, and the request gets a new try', async () => {
    const id = await w.sent();
    const holder = await w.pg.admin('prb_central');
    const p = startEntry(mainJs, base());
    try {
      // The lock of a record of this drive: the run waits before the insert.
      await holder.query('select pg_advisory_lock(7265, hashtext($1))', [NEW_CODE]);
      await claimed(id);
      await stopped(p);
    } finally {
      await p.kill();
      await holder.end();
    }
    expect(await w.requestRow(id)).toEqual({ state: 'running', attempts: 1, result_code: null });
    expect(await w.versions()).toBe(0);
    await w.dueAgain(id);
    const next = startEntry(mainJs, base());
    try {
      await expect
        .poll(async () => (await w.requestRow(id)).state, { timeout: 60_000 })
        .toBe('recorded');
      await stopped(next);
      linesOf(next);
    } finally {
      await next.kill();
    }
    expect(await w.versions()).toBe(1);
  });
});
