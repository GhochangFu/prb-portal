// Test support of the download of a full re-check list (R1-55): the path of route 12, the given
// states GX, GS and GL of the test-case file on the publish world, the bulk items of the stream
// tests, the audit events of the download, a listening server for the raw stream reads, and the
// records of the PostgreSQL statement log. This file is test support (no test).
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CODE, recheckTestApplications } from '@prb/drive-config/test-support';
import type { RecheckApplication } from '@prb/drives';
import { expect } from 'vitest';
import { versionOf, type PublishWorld } from './publish-world.js';
import type { Row } from './staff-world.js';

const CENTRAL = 'prb_central';
export const EXPORT_ACTION = 'drive_config.recheck_exported';

/** The path of route 12 for a list (the text of the query value as it is). */
export const exportPath = (list: string, code: string = CODE, version = '2'): string =>
  `${versionOf(code, version)}/recheck/export?list=${list}`;

/** A copy of A-0001 with another ID. */
export function copyOfA1(applicationId: string): RecheckApplication {
  const [a1] = recheckTestApplications();
  if (a1 === undefined) throw new Error('no application A-0001');
  return { ...a1, applicationId };
}

/** The ID text of the newest re-check list of kp_cons_2024 version 2. */
export async function newestRecheckId(w: PublishWorld): Promise<string> {
  return w.central(async (c) => {
    const result = await c.query<{ id: string }>(
      'select id::text as id from public.drive_config_recheck where drive_code = $1 and to_version = 2 order by id desc limit 1',
      [CODE],
    );
    const id = result.rows[0]?.id;
    if (id === undefined) throw new Error('no re-check list');
    return id;
  });
}

/** GX: G2, the fake port gives 2500 copies of A-0001 (B-00001 to B-02500), SA1 publishes 2. */
export async function gx(w: PublishWorld): Promise<{ recheckId: string }> {
  await w.g2();
  w.fake.set(
    CODE,
    Array.from({ length: 2500 }, (_, index) => copyOfA1(`B-${String(index + 1).padStart(5, '0')}`)),
  );
  await w.publishAs('SA1', CODE, 2);
  return { recheckId: await newestRecheckId(w) };
}

/** Runs fn as the superuser in 1 transaction with the audit context of the test-case file. */
function asAuditedSuperuser(
  w: PublishWorld,
  fn: (c: Parameters<Parameters<PublishWorld['central']>[0]>[0]) => Promise<void>,
): Promise<void> {
  return w.central(async (c) => {
    await c.query('begin');
    try {
      await c.query(
        "select set_config('prb.actor_role', 'system', true), set_config('prb.actor_id', 'staff-test', true), set_config('prb.reason', 'test', true)",
      );
      await fn(c);
      await c.query('commit');
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** GS: G3, then the list of G3 stale and 1 new list with the 5 items of the test-case file. */
export async function gs(w: PublishWorld): Promise<{ recheckId: string }> {
  await w.g3();
  await asAuditedSuperuser(w, async (c) => {
    await c.query(
      "update public.drive_config_recheck set state = 'stale' where drive_code = $1 and to_version = 2",
      [CODE],
    );
    const inserted = await c.query<{ id: string }>(
      "insert into public.drive_config_recheck (drive_code, from_version, to_version, state, made_at, checked, not_eligible, fee_changed, other_version, marker_count, marker_last_id) values ($1, 1, 2, 'awaiting_approval', now(), 5, 2, 3, 0, 5, 'a-3') returning id::text as id",
      [CODE],
    );
    await c.query(
      "insert into public.drive_config_recheck_item (recheck_id, application_id, kind, status, channel, age_result, failed_rules, old_fee_paise, old_fee_code, new_fee_paise, new_fee_code, difference_paise) values ($1::bigint, '-A1', 'not_eligible', 'submitted', null, '=HYPERLINK(\"http://evil.example\",\"x\")', '[\"@x\", \"+y\"]', null, null, null, null, null), ($1::bigint, 'A-2', 'not_eligible', 'submitted', null, 'over_age', '[\"age\", \"domicile_ur\"]', null, null, null, null, null), ($1::bigint, 'a-3', 'fee_change', 'submitted', 'online', null, null, 17000, null, 16000, null, -1000), ($1::bigint, 'B-4', 'fee_change', 'draft', 'esahaj', null, null, 19300, null, null, '＝1', null), ($1::bigint, 'A-5', 'fee_change', 'submitted', 'online', null, null, null, 'a,\"b\"', 2000, null, null)",
      [inserted.rows[0]?.id],
    );
  });
  return { recheckId: await newestRecheckId(w) };
}

/** GL: G2, the fake port gives no application, SA1 publishes 2, then 3 items as the superuser. */
export async function gl(w: PublishWorld): Promise<{ recheckId: string }> {
  await w.g2();
  w.fake.set(CODE, []);
  await w.publishAs('SA1', CODE, 2);
  const recheckId = await newestRecheckId(w);
  await asAuditedSuperuser(w, async (c) => {
    await c.query(
      "insert into public.drive_config_recheck_item (recheck_id, application_id, kind, status, channel, age_result, failed_rules, old_fee_paise, old_fee_code, new_fee_paise, new_fee_code, difference_paise) values ($1::bigint, 'LOGQ-7731', 'not_eligible', 'submitted', null, 'ageq_zz', '[\"ruleq_zz\"]', null, null, null, null, null), ($1::bigint, 'LOGQ-7732', 'fee_change', 'submitted', 'online', null, null, 7654321, null, 7654999, null, 678), ($1::bigint, 'LOGQ-7733', 'fee_change', 'submitted', 'online', null, null, 7654321, null, 7654999, null, 678)",
      [recheckId],
    );
  });
  return { recheckId };
}

/**
 * Adds `count` fee items to a list with generate_series, as the superuser with the guard off (no
 * audit rows: a bulk test seed). The IDs are `<prefix><n>` with n padded to `digits` digits; each
 * item has a new_fee_code of `codeLength` characters x (edit E6: a file that the socket buffers
 * cannot hold).
 */
export async function addFeeItems(
  w: PublishWorld,
  input: { recheckId: string; prefix: string; count: number; digits: number; codeLength: number },
): Promise<void> {
  await w.pg.guardOff(CENTRAL, (c) =>
    c.query(
      "insert into public.drive_config_recheck_item (recheck_id, application_id, kind, status, channel, old_fee_paise, new_fee_code) select $1::bigint, $2::text || lpad(n::text, $4::int, '0'), 'fee_change', 'submitted', 'online', 17000, repeat('x', $5::int) from generate_series(1, $3::int) as n",
      [input.recheckId, input.prefix, input.count, input.digits, input.codeLength],
    ),
  );
}

/** The audit events of the download, ordered by id. */
export function exportEvents(w: PublishWorld): Promise<Row[]> {
  return w.auditEvents(EXPORT_ACTION);
}

/** The `rows` and the `recheckId` of the new value of an event. */
export function valueOf(event: Row | undefined): { rows: number; recheckId: string } {
  expect(event).toBeDefined();
  return event?.new_value as { rows: number; recheckId: string };
}

/** M on a port of 127.0.0.1 (for the raw reads of the stream tests). */
export async function listen(w: PublishWorld): Promise<{ origin: string; close(): Promise<void> }> {
  const server = w.M.app.getHttpServer() as HttpServer;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${String(port)}`,
    close: () =>
      new Promise<void>((resolve) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

/**
 * The records of a PostgreSQL server log (prefix `%m [%p] `): a record starts at a line with
 * `[<pid>] <LEVEL>:` and has the continuation lines after it.
 */
export function logRecords(log: string): { pid: string; kind: string; text: string }[] {
  const out: { pid: string; kind: string; text: string }[] = [];
  for (const line of log.split('\n')) {
    const start = /\[(\d+)\] ([A-Z]+):\s/.exec(line);
    const last = out[out.length - 1];
    if (start !== null) out.push({ pid: start[1] ?? '', kind: start[2] ?? '', text: line });
    else if (last !== undefined) last.text += `\n${line}`;
  }
  return out;
}

/** The statement records of a log: each record but the DETAIL records (the bound parameters). */
export function statementsOf(log: string): string[] {
  return logRecords(log)
    .filter((record) => record.kind !== 'DETAIL')
    .map((record) => record.text);
}

/** The number of the sessions of prb_admin in the state. */
export async function appSessions(w: PublishWorld, state: string): Promise<number> {
  return w.central(async (c) => {
    const result = await c.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where usename = 'prb_admin' and state = $1",
      [state],
    );
    return result.rows[0]?.n ?? -1;
  });
}
