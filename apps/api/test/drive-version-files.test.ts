// The download of the 3 files of a recorded version (R1-108, owner answers Q2 (a) and Q3 (a)): the
// headers, the roles, the audit event before the file, and the files that do not exist.
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT, runDriveConfigCli } from '@prb/drive-config';
import { CODE } from '@prb/drive-config/test-support';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  usePublishWorld,
  versionOf,
  type PublishName,
  type PublishWorld,
} from './publish-world.js';
import { eventsOf, expectError } from './staff-world.js';

const world = usePublishWorld();

const ACTION = 'drive_config.file_downloaded';
const FILES = [
  { name: 'config', fileName: 'v1.json' },
  { name: 'candidates', fileName: 'v1.candidates.json' },
  { name: 'open-points', fileName: 'open-points.json' },
] as const;

// The answer of a download with the body as bytes.
async function download(
  w: PublishWorld,
  caller: PublishName | null,
  name: string,
  code = CODE,
  version: number | string = 1,
): Promise<request.Response> {
  return w.send(caller, 'get', `${versionOf(code, version)}/files/${name}`);
}

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');

describe('the files of a recorded version', () => {
  it('TC-R1-108-85 (download) the 3 files make a drives tree that passes the check', async () => {
    const w = world();
    const root = await mkdtemp(join(tmpdir(), 'prb-download-'));
    try {
      await mkdir(join(root, CODE));
      for (const { name, fileName } of FILES) {
        const res = await download(w, 'SA1', name);
        expect(res.status, res.text).toBe(200);
        const folder = name === 'open-points' ? root : join(root, CODE);
        await writeFile(join(folder, fileName), res.text);
      }
      const out: string[] = [];
      const err: string[] = [];
      const file = join(root, CODE, 'v1.json');
      const exit = await runDriveConfigCli(
        ['check', file, '--root', root],
        {},
        {
          out: (line) => out.push(line),
          err: (line) => err.push(line),
        },
      );
      expect(err).toEqual([]);
      expect(exit).toBe(0);
      expect(JSON.parse(out.join('\n'))).toMatchObject({
        status: 'passed',
        contentHash: await w.hashOf(CODE, 1),
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('TC-R1-108-86 a super admin and a PRB admin get each file with 1 audit event', async () => {
    const w = world();
    for (const caller of ['SA1', 'PA1'] as const) {
      await w.cookie(caller);
      const before = await w.snapshot();
      const seen = (await w.auditEvents(ACTION)).length;
      for (const { name, fileName } of FILES) {
        const res = await download(w, caller, name);
        expect(res.status, res.text).toBe(200);
        expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
        expect(res.headers['content-disposition']).toBe(`attachment; filename="${fileName}"`);
        expect(res.headers['content-length']).toBe(String(Buffer.byteLength(res.text, 'utf8')));
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        const events = await w.auditEvents(ACTION);
        expect(events.at(-1)).toMatchObject({
          actor_id: w.account(caller).account.id,
          object_type: 'drive_config',
          object_id: `${CODE}/1`,
          old_value: null,
          new_value: { name, sha256: sha256(res.text) },
        });
      }
      expect(await w.auditEvents(ACTION)).toHaveLength(seen + 3);
      const after = await w.snapshot();
      expect(after.tables).toStrictEqual(before.tables);
      expect(after.audit).toStrictEqual({
        event: before.audit.event + 3,
        change: before.audit.change,
      });
    }
  });

  it('TC-R1-108-86 (refused) no login, another role and a file that does not exist', async () => {
    const w = world();
    for (const caller of ['SA1', 'PU1'] as const) await w.cookie(caller);
    // t_failed has version 1 with no test candidate file.
    const before = await w.snapshot();
    for (const { name } of FILES) {
      expectError(await download(w, null, name), 401, 'unauthorized');
      expectError(await download(w, 'PU1', name), 403, 'forbidden');
    }
    for (const name of ['v1.json', '..%2Fx', 'Config', 'constructor', 'open-points.json']) {
      expectError(await download(w, 'SA1', name), 404, 'file_not_found');
    }
    for (const name of ['candidates', 'open-points']) {
      expectError(await download(w, 'SA1', name, 't_failed'), 404, 'file_not_found');
    }
    expectError(await download(w, 'SA1', 'config', 'no_drive'), 404, 'drive_not_found');
    expectError(await download(w, 'SA1', 'config', 'x;y'), 404, 'drive_not_found');
    expectError(await download(w, 'SA1', 'config', CODE, 9), 404, 'version_not_found');
    expectError(await download(w, 'SA1', 'config', CODE, 'v1'), 400, 'bad_request');
    expectError(await download(w, 'SA1', 'config?name=x'), 400, 'bad_request');
    await w.nothingChanged(before);
  });

  it('TC-R1-108-86 (audit fails) no file goes out when the audit event cannot be written', async () => {
    const w = world();
    await w.cookie('SA1');
    const before = await w.snapshot();
    await w.central((c) => c.query('revoke insert on public.audit_event from prb_app'));
    let answers: request.Response[];
    try {
      answers = [];
      for (const { name } of FILES) answers.push(await download(w, 'SA1', name));
    } finally {
      await w.central((c) => c.query('grant insert on public.audit_event to prb_app'));
    }
    for (const res of answers) {
      expectError(res, 500, 'internal_error');
      expect(Object.keys(res.body as object).sort()).toStrictEqual(['error', 'requestId']);
      expect(res.headers['content-disposition']).toBeUndefined();
    }
    expect(eventsOf(w.M, 'config_publish_failed')).toHaveLength(3);
    await w.nothingChanged(before);
  });

  it('TC-R1-108-87 the Bengali names are readable UTF-8 text with no byte order mark', async () => {
    const w = world();
    const res = await download(w, 'SA1', 'config');
    expect(res.status, res.text).toBe(200);
    expect(res.text.codePointAt(0)).toBe('{'.codePointAt(0));
    expect(res.text).not.toMatch(/\\u[0-9a-f]{4}/i);
    const committed = JSON.parse(
      await readFile(join(DEFAULT_DRIVES_ROOT, CODE, 'v1.json'), 'utf8'),
    ) as { names: { bn: string } };
    expect(committed.names.bn).toMatch(/[\u0980-\u09ff]/);
    expect(res.text).toContain(committed.names.bn);
    expect((JSON.parse(res.text) as typeof committed).names).toStrictEqual(committed.names);
  });
});
