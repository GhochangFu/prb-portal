// The recorder of the audit acceptance test (R1-36). It listens to each HTTP answer of the apps
// under test (the channel `http.server.response.finish` of Node.js) and keeps the route and the
// request ID. The audit rows have the same request ID, so each real request is linked to its rows.
// The rows are read only with the read functions of the audit log view (R1-28) and with the login
// of the admin group: a row that these functions do not give does not count as "in the log".
// This file is test support (no test).
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  findAuditChange,
  findAuditEvent,
  listAuditChanges,
  listAuditEvents,
  openDatabase,
  parseConnectionUrl,
  type AuditChangeDetail,
  type AuditEventDetail,
} from '@prb/audit';
import { withAdmin, type AuditWorld } from '@prb/test-world';
import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import {
  CATALOG,
  PROCESSES,
  type Actor,
  type Area,
  type AuditedEntry,
  type Entry,
} from './audit-acceptance-catalog.js';
import { RECORDS } from './audit-acceptance-records.js';

const FINISH = 'http.server.response.finish';
const PAGE = 500;
const EVER = { from: '2000-01-01T00:00:00.000Z', to: '2100-01-01T00:00:00.000Z' };
const EVENT_FILTER = {
  ...EVER,
  actorId: null,
  actorRole: null,
  action: null,
  objectType: null,
  objectId: null,
};
const CHANGE_FILTER = {
  ...EVER,
  actorId: null,
  actorRole: null,
  tableName: null,
  operation: null,
  rowId: null,
};

export type FoundEvent = AuditEventDetail & { database: string };
export type FoundChange = AuditChangeDetail & { database: string };

/** The rows of the audit log that are new since the last read. */
export interface AuditRows {
  events: FoundEvent[];
  changes: FoundChange[];
}

/** 1 answer of an app under test. */
interface Answered {
  route: string; // 'POST /candidate/v1/session'
  status: number;
  requestId: string;
  ip: string | undefined; // the address that the request gave
  device: string | undefined;
  reason: string | undefined; // the reason that the person gave in the body
}

type RoutedRequest = IncomingMessage & { route?: { path?: unknown }; body?: unknown };

function headerOf(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function reasonOf(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null || !('reason' in body)) return undefined;
  return typeof body.reason === 'string' ? body.reason.trim() : undefined;
}

function answeredOf(message: unknown): Answered | undefined {
  const { request, response } = message as { request: RoutedRequest; response: ServerResponse };
  const path = request.route?.path; // set by Express for a request that has a route
  const requestId = response.getHeader('x-request-id');
  if (typeof path !== 'string' || typeof requestId !== 'string') return undefined;
  return {
    route: `${request.method ?? ''} ${path}`,
    status: response.statusCode,
    requestId,
    ip: headerOf(request.headers['x-forwarded-for']),
    device: request.headers['user-agent'],
    reason: reasonOf(request.body),
  };
}

// Reads all pages of the list, then the details of the rows that are not known. A drive row can come
// late with an earlier time, so the read does not stop at a known row.
async function newRows<Row extends { id: string; recordedAt: string }, Detail>(
  known: Set<string>,
  list: (after: { recordedAt: string; id: string } | null) => Promise<Row[]>,
  find: (id: string) => Promise<Detail | undefined>,
): Promise<Detail[]> {
  const ids: string[] = [];
  let after: { recordedAt: string; id: string } | null = null;
  for (;;) {
    const page: Row[] = await list(after);
    for (const row of page) if (!known.has(row.id)) ids.push(row.id);
    const last = page.at(-1);
    if (last === undefined || page.length < PAGE) break;
    after = { recordedAt: last.recordedAt, id: last.id };
  }
  const details: Detail[] = [];
  for (const id of ids.reverse()) {
    known.add(id);
    const detail = await find(id);
    if (detail === undefined) throw new Error('the view gives a list row with no detail');
    details.push(detail);
  }
  return details;
}

/** The reader of 1 test file. The IDs that it gave once are not given again. */
export interface AuditReader {
  fresh(): Promise<AuditRows>;
}

// prb_central and each drive database of the test server. A row of drive_database can name another
// server in a test, so the names come from PostgreSQL.
async function auditDatabases(pg: AuditWorld): Promise<string[]> {
  return withAdmin(pg, 'postgres', async (client) => {
    const result = await client.query<{ datname: string }>(
      "select datname from pg_database where datname = 'prb_central' or datname like 'prb\\_drive\\_%' order by datname",
    );
    return result.rows.map((row) => row.datname);
  });
}

export function auditReader(pg: AuditWorld): AuditReader {
  const known = new Map<string, Set<string>>();
  const knownOf = (key: string): Set<string> => {
    const set = known.get(key) ?? new Set<string>();
    known.set(key, set);
    return set;
  };
  const target = parseConnectionUrl(pg.adminGroupUrl);
  return {
    async fresh() {
      const rows: AuditRows = { events: [], changes: [] };
      for (const database of await auditDatabases(pg)) {
        const db = openDatabase<unknown>({ ...target, database }, 1);
        try {
          const events = await newRows(
            knownOf(`${database} event`),
            (after) => listAuditEvents(db, EVENT_FILTER, after, PAGE),
            (id) => findAuditEvent(db, id),
          );
          const changes = await newRows(
            knownOf(`${database} change`),
            (after) => listAuditChanges(db, CHANGE_FILTER, after, PAGE),
            (id) => findAuditChange(db, id),
          );
          rows.events.push(...events.map((event) => ({ ...event, database })));
          rows.changes.push(...changes.map((change) => ({ ...change, database })));
        } finally {
          await db.destroy();
        }
      }
      return rows;
    },
  };
}

const STAFF_ROLES = ['prb_user', 'prb_admin', 'super_admin'];

// The object, the values and the reason of the action, as RECORDS has them.
function expectParts(event: FoundEvent): void {
  const expected = RECORDS[event.action];
  if (expected === undefined) throw new Error(`${event.action} is not in RECORDS`);
  expect(expected.objects, `${event.action}: object type`).toContain(event.objectType);
  const parts = {
    id: event.objectId,
    old: event.oldValueText,
    new: event.newValueText,
    reason: event.reason,
  };
  for (const part of expected.parts) {
    expect(parts[part] ?? '', `${event.action}: ${part}`).not.toBe('');
  }
}

// The user, the role, the object, the time, the IP address and the device (design 14.1).
function expectRecord(event: FoundEvent, answered: Answered, actor: Actor): void {
  const name = `${answered.route} ${event.action}`;
  if (actor === 'staff') expect(STAFF_ROLES, name).toContain(event.actorRole);
  else expect(event.actorRole, name).toBe(actor);
  if (actor === 'anonymous' || actor === 'system') expect(event.actorId, name).toBeNull();
  else expect(event.actorId, name).toMatch(/^[0-9a-f-]{36}$/);
  // The event of an application is in the database of its drive, with the change.
  if (event.action.startsWith('application.')) {
    expect(event.database, `${name}: database`).toMatch(/^prb_drive_/);
  }
  expectParts(event);
  if (actor === 'candidate' && event.objectType === 'candidate_account') {
    expect(event.objectId, `${name}: the own account`).toBe(event.actorId);
  }
  // An event of the system has no address of its own: the request ID links it to the person.
  const { ip, device } = actor === 'system' ? { ip: null, device: null } : answered;
  expect(event.ip, `${name}: IP address`).toBe(ip);
  expect(event.device, `${name}: device`).toBe(device);
  expect(Math.abs(Date.now() - Date.parse(event.recordedAt)), `${name}: time`).toBeLessThan(
    10 * 60_000,
  );
}

// The old and the new value of a change, as the operation has them.
function expectValues(change: FoundChange): void {
  const name = `${change.operation} ${change.tableName}`;
  if (change.operation === 'TRUNCATE') return;
  expect(change.oldRowText !== null, `${name}: old value`).toBe(change.operation !== 'INSERT');
  expect(change.newRowText !== null, `${name}: new value`).toBe(change.operation !== 'DELETE');
}

/** What 1 test file proved. */
interface Proof {
  actions: Set<string>;
  tables: Set<string>;
}

export interface Acceptance {
  /** Runs 1 job or command of PROCESSES and compares its rows with the catalog. */
  process(name: string, run: () => Promise<unknown>): Promise<AuditRows>;
  /** The last test of the file: each entry of the area ran and each action and table showed. */
  expectAreaProved(): void;
}

// Each problem as 1 text, so that a failure names each function at once.
function gapsOf(proofs: Map<string, Proof>, entries: [string, Entry][]): string[] {
  const gaps: string[] = [];
  for (const [name, entry] of entries) {
    const proof = proofs.get(name);
    if (proof === undefined) {
      gaps.push(`${name}: did not run with success`);
      continue;
    }
    const actions = entry.kind === 'audited' ? entry.actions : [];
    for (const action of [...actions, ...(entry.refusals ?? [])]) {
      if (!proof.actions.has(action)) gaps.push(`${name}: no event ${action}`);
    }
    const tables = entry.tables ?? [];
    for (const table of tables) {
      if (!proof.tables.has(table)) gaps.push(`${name}: no change of ${table}`);
    }
    for (const table of proof.tables) {
      if (!tables.includes(table)) gaps.push(`${name}: a change of ${table} is not in the catalog`);
    }
  }
  return gaps;
}

/**
 * Registers the hooks of a test file. Call it after the world of the file: its afterEach then runs
 * before the afterEach of the world, with the databases still open.
 */
export function useAcceptance(area: Area, world: () => AuditWorld): Acceptance {
  const proofs = new Map<string, Proof>();
  let answers: Answered[] = [];
  let reader: AuditReader | undefined;

  const listen = (message: unknown): void => {
    const answered = answeredOf(message);
    if (answered !== undefined) answers.push(answered);
  };
  const proofOf = (name: string): Proof => {
    const proof = proofs.get(name) ?? { actions: new Set<string>(), tables: new Set<string>() };
    proofs.set(name, proof);
    return proof;
  };
  const read = (): Promise<AuditRows> => {
    reader ??= auditReader(world());
    return reader.fresh();
  };

  function checkAnswer(answered: Answered, rows: AuditRows): void {
    const { route, status, requestId } = answered;
    const entry = CATALOG[route];
    if (entry === undefined) throw new Error(`${route} is not in the catalog`);
    if (entry.kind === 'refused') return;
    const events = rows.events.filter((event) => event.requestId === requestId);
    const changes = rows.changes.filter((change) => change.requestId === requestId);
    const actions = events.map((event) => event.action);
    changes.forEach(expectValues);
    // A change of a table with no event would hide who did what.
    if (changes.length > 0) expect(events.length, `${route}: change, no event`).toBeGreaterThan(0);
    const { refusals = [], also = [], tables = [] } = entry;
    if (status >= 400) {
      expect([...refusals, ...also], `${route} ${String(status)}`).toEqual(
        expect.arrayContaining(actions),
      );
      if (actions.length === 0) return;
      const person = route.includes(' /admin/') ? 'staff' : 'candidate';
      const actor = entry.kind === 'audited' ? entry.actor : person;
      events.forEach((event) => {
        expectRecord(event, answered, actor);
      });
      expect(tables, `${route}: the tables of a refused call`).toEqual(
        expect.arrayContaining(changes.map((change) => change.tableName)),
      );
      const proof = proofOf(`${route} refused`);
      actions.forEach((action) => proof.actions.add(action));
      return;
    }
    if (entry.kind === 'audited' && entry.quiet !== undefined && actions.length === 0) {
      return; // nothing changed: the check above shows that there is no change row
    }
    const proof = proofOf(route);
    actions.forEach((action) => proof.actions.add(action));
    changes.forEach((change) => proof.tables.add(change.tableName));
    if (entry.kind === 'unlogged') {
      // The miss is in the fixed list. When a later item adds the event, the catalog must say so.
      expect(
        actions.filter((action) => !also.includes(action)),
        `${route}: has an event now`,
      ).toEqual([]);
      return;
    }
    checkEvents(entry, answered, events);
  }

  // The users of the events are accounts, and the change rows of the request have the same user.
  async function checkUsers(done: Answered[], rows: AuditRows): Promise<void> {
    const people = new Map<string, FoundEvent>();
    for (const event of rows.events) {
      if (event.requestId === null || event.actorId === null || event.actorRole === 'system')
        continue;
      if (done.some((one) => one.requestId === event.requestId)) {
        people.set(event.requestId, event);
      }
    }
    if (people.size === 0) return;
    for (const change of rows.changes) {
      const event = people.get(change.requestId ?? '');
      // The system can add a change of its own in the request, as the automatic hold of R1-68.
      if (event === undefined || change.actorRole === 'system') continue;
      const name = `${event.action} ${change.tableName}`;
      expect(change.actorId, `${name}: the user of the change`).toBe(event.actorId);
      expect(change.actorRole, `${name}: the role of the change`).toBe(event.actorRole);
    }
    const users = [...new Set([...people.values()].map((event) => event.actorId))];
    const found = await withAdmin(world(), 'prb_central', (client) =>
      client.query(
        'select id from public.candidate_account where id::text = any ($1::text[]) union select id from public.staff_account where id::text = any ($1::text[])',
        [users],
      ),
    );
    expect(found.rowCount, 'each user of an event is an account').toBe(users.length);
  }

  function checkEvents(entry: AuditedEntry, answered: Answered, events: FoundEvent[]): void {
    const { route } = answered;
    const actions = events.map((event) => event.action);
    const { also = [], bySystem = [] } = entry;
    const known = [...entry.actions, ...also, ...bySystem];
    expect(
      actions.some((action) => entry.actions.includes(action)),
      `${route}: the audit log has no event of this request`,
    ).toBe(true);
    expect(known, `${route}: an event that is not in the catalog`).toEqual(
      expect.arrayContaining(actions),
    );
    // The reason that the person gave is in the log.
    if (answered.reason !== undefined) {
      expect(
        events.map((event) => event.reason),
        `${route}: reason`,
      ).toContain(answered.reason);
    }
    events.forEach((event) => {
      expectRecord(event, answered, bySystem.includes(event.action) ? 'system' : entry.actor);
    });
  }

  async function settle(): Promise<AuditRows> {
    const done = answers;
    answers = [];
    const rows = await read();
    for (const answered of done) checkAnswer(answered, rows);
    await checkUsers(done, rows);
    return rows;
  }

  beforeEach(async () => {
    answers = [];
    await read(); // the rows of the setup
    subscribe(FINISH, listen);
  });

  afterEach(async () => {
    unsubscribe(FINISH, listen);
    await settle();
  });

  afterAll(() => {
    unsubscribe(FINISH, listen);
  });

  return {
    async process(name, run) {
      const entry = PROCESSES[name];
      if (entry === undefined) throw new Error(`${name} is not in the catalog`);
      await settle();
      await run();
      const rows = await read();
      const proof = proofOf(name);
      rows.events.forEach((event) => proof.actions.add(event.action));
      rows.changes.forEach((change) => {
        proof.tables.add(change.tableName);
        expectValues(change);
      });
      if (entry.kind === 'audited') {
        expect(rows.events.length, `${name}: no event`).toBeGreaterThan(0);
        for (const event of rows.events) {
          expect([...entry.actions, ...(entry.also ?? [])], name).toContain(event.action);
          expect(event.actorRole, `${name} ${event.action}`).toBe(entry.actor);
          expectParts(event);
          const { jobs = [] } = RECORDS[event.action] ?? {};
          if (jobs.length > 0) expect(jobs, `${name}: name of the job`).toContain(event.actorId);
        }
      } else {
        expect(rows.events, `${name}: has an event now`).toEqual([]);
      }
      return rows;
    },
    expectAreaProved() {
      const entries = Object.entries({ ...CATALOG, ...PROCESSES }).filter(
        ([, entry]) => entry.area === area && entry.kind !== 'refused',
      );
      expect(entries.length).toBeGreaterThan(0);
      const merged = new Map(proofs);
      // The events of the refused requests prove the actions of `refusals`.
      for (const [name, proof] of proofs) {
        const route = name.replace(/ refused$/, '');
        const target = merged.get(route);
        if (name === route || target === undefined) continue;
        merged.set(route, {
          actions: new Set([...target.actions, ...proof.actions]),
          tables: target.tables,
        });
      }
      expect(gapsOf(merged, entries)).toEqual([]);
    },
  };
}
