// The loop of the recorder in the test process, and the rights of its login (R1-108, design §16.1).
import { testPassword } from '@prb/testing';
import { ADMIN, APP, RECORDER, sqlState, type Login } from '@prb/test-world';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startRecorder, type RecorderOptions, type RunningRecorder } from '../src/app.js';
import type { RecorderConfig } from '../src/config.js';
import { LogCapture } from './log-capture.js';
import { startRecorderWorld, type Client, type RecorderWorld } from './recorder-world.js';

const CENTRAL = 'prb_central';
const HASH = 'a'.repeat(64);

let w: RecorderWorld;
const open: RunningRecorder[] = [];

beforeAll(async () => {
  w = await startRecorderWorld();
});

afterAll(async () => {
  await w.stop();
});

beforeEach(() => w.clean());

afterEach(async () => {
  for (const recorder of open.splice(0)) await recorder.close();
});

// A recorder with short waits. The test closes it at its end.
async function start(url: string, options: RecorderOptions = {}) {
  const log = new LogCapture();
  const config: RecorderConfig = {
    databaseUrl: url,
    reservedDriveCodes: new Set(['kp_cons_2028']),
    logLevel: 'info',
    telemetry: { exporter: 'none', endpoint: null, metricIntervalMs: 60_000, warnDisabled: false },
  };
  const recorder = await startRecorder(config, {
    logStream: log,
    idleMs: 50,
    faultMs: 50,
    ...options,
  });
  open.push(recorder);
  return { recorder, log, events: () => log.parsed().map((line) => line.event) };
}

const stateOf = async (id: string) => (await w.requestRow(id)).state;

describe('startRecorder', () => {
  it('TC-R1-108-81 (process) records a sent draft and opens no port', async () => {
    const { recorder, log } = await start(w.pg.recorderUrl);
    // The request comes after the first empty runs.
    await new Promise((resolve) => setTimeout(resolve, 200));
    const id = await w.sent();
    await expect.poll(() => stateOf(id), { timeout: 30_000 }).toBe('recorded');
    expect(await w.versions()).toBe(1);
    expect(process.getActiveResourcesInfo()).not.toContain('TCPServerWrap');
    await recorder.close();
    expect(await recorder.finished).toBe('closed');
    const lines = log.parsed();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 30,
      service: 'recorder',
      event: 'recorder_request_done',
      msg: 'recorder_request_done',
      requestId: id,
      code: 'recorded',
    });
  });

  it('TC-R1-108-80 (start) tries again when the database does not answer at the start', async () => {
    await w.superuser((client) => client.query('alter role prb_recorder nologin'));
    let running;
    try {
      running = await start(w.pg.recorderUrl);
      const { events } = running;
      await expect.poll(() => events().length, { timeout: 20_000 }).toBeGreaterThan(1);
      expect(new Set(events())).toEqual(new Set(['recorder_fault']));
    } finally {
      await w.superuser((client) => client.query('alter role prb_recorder login'));
    }
    const id = await w.sent();
    await expect.poll(() => stateOf(id), { timeout: 30_000 }).toBe('recorded');
    for (const line of running.log.lines) expect(line).not.toContain(RECORDER.password);
  });

  it('TC-R1-108-117 (app) another login ends the loop with 1 line and claims nothing', async () => {
    const id = await w.sent();
    for (const url of [w.pg.migratorUrl, w.pg.appUrl, w.pg.adminGroupUrl]) {
      const { recorder, log } = await start(url);
      expect(await recorder.finished).toBe('refused');
      expect(log.parsed()).toEqual([
        expect.objectContaining({ level: 50, event: 'recorder_stopped', code: 'not_record_login' }),
      ]);
    }
    expect(await w.requestRow(id)).toEqual({ state: 'queued', attempts: 0, result_code: null });
  });

  it('TC-R1-108-117 (close) the stop does not wait for the next run or the next try', async () => {
    const idle = await start(w.pg.recorderUrl, { idleMs: 60_000 });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const wrong = new URL(w.pg.recorderUrl);
    wrong.password = testPassword('wrong');
    const fault = await start(wrong.href, { faultMs: 60_000 });
    await expect.poll(fault.events, { timeout: 10_000 }).toEqual(['recorder_fault']);
    const started = Date.now();
    await Promise.all([idle.recorder.close(), fault.recorder.close(), fault.recorder.close()]);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(await idle.recorder.finished).toBe('closed');
    expect(await fault.recorder.finished).toBe('closed');
  });
});

describe('the rights of the logins', () => {
  async function codeOf(login: Login, fn: (client: Client) => Promise<unknown>): Promise<unknown> {
    const client = await w.pg.as(login.user, login.password, CENTRAL);
    try {
      return await sqlState(fn(client));
    } finally {
      await client.end();
    }
  }

  it('TC-R1-108-81 (rights) the API logins cannot add a version, and the recorder changes no other row', async () => {
    const id = await w.sent();
    for (const login of [APP, ADMIN]) {
      const code = await codeOf(login, (c) =>
        c.query(
          "insert into drive_config_version (drive_code, version, content_hash, content, rules_version) values ('kp_cons_2027', 1, $1, '{}', 'x')",
          [HASH],
        ),
      );
      expect(code, login.user).toBe('42501');
    }
    const refused: Record<string, (c: Client) => Promise<unknown>> = {
      event: (c) => c.query("update audit_event set action = 'x'"),
      draft: (c) => c.query("update drive_config_draft set config = '{}'"),
      staff: (c) => c.query("update staff_account set role = 'super_admin'"),
      version: (c) => c.query('delete from drive_config_version'),
      readEvent: (c) => c.query('select * from audit_event'),
      readChange: (c) => c.query('select * from audit_change'),
    };
    for (const [name, fn] of Object.entries(refused)) {
      expect(await codeOf(RECORDER, fn), name).toBe('42501');
    }
    expect(await w.versions()).toBe(0);
    expect(await stateOf(id)).toBe('queued');
  });
});
