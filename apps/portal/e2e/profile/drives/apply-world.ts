// The world of the application page tests in the browser (R1-14): the fixture `apply` on the
// fixture `drives` of drives-world.ts. Before each test it removes each application_draft row of
// each drive database (as the superuser with no trigger, a test reset), so each test starts with
// no draft (and, R1-16, no application row, no outbox row and the number sequence at 1). It has the helpers of the draft routes (through page.request, with the Origin of the
// portal) and reads the rows of a drive database as the superuser.
import type { APIResponse, Page } from '@playwright/test';
import pg from 'pg';
import { readState } from '../state';
import { ORIGIN, type Row } from '../world';
import { test as base } from './drives-world';

export { P1, P2, T1, T2, expect } from './drives-world';
export type { CandValues } from './drives-world';

// The accounts of the test-case file that drives-world.ts does not have.
export const P6 = {
  dob: '1991-01-01',
  gender: 'transgender',
  category: 'UR',
  state: 'IN-WB',
} as const;

// The bodies of the test-case file for wbp_cons_2024.
export function SVC_H(y: number, m: number, d: number): Record<string, unknown> {
  return {
    service_group: 'H',
    service_years: y,
    service_months: m,
    service_days: d,
    nco: false,
    msp: false,
  };
}

export const DBW = 'wbp_cons_2024';

/** The route of the draft of a drive. */
export function APP(code: string): string {
  return `/candidate/v1/drives/${code}/application`;
}

export interface DraftCounts {
  drafts: number;
  events: number;
}

export interface Apply {
  /** POST of the draft through page.request (the cookies of the page). */
  draft(page: Page, code?: string): Promise<APIResponse>;
  /** PUT of a section through page.request. */
  save(
    page: Page,
    section: string,
    version: number,
    values: Record<string, unknown>,
    code?: string,
  ): Promise<APIResponse>;
  /** The number of application_draft rows and of audit_event rows of the drive database. */
  draftCounts(code?: string): Promise<DraftCounts>;
  /** The application_draft rows of the drive database, ordered by id. */
  draftRows(code?: string): Promise<Row[]>;
  /** The audit_event rows of the drive database with the action, ordered by id. */
  driveEvents(action: string, code?: string): Promise<Row[]>;
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

function ignore(): void {
  // The errors of a closed connection.
}

// A superuser client of a database of the server for the time of fn.
async function asAdmin<T>(database: string, fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(setting('PRB_E2E_ADMIN_URL'));
  url.pathname = `/${database}`;
  const client = new pg.Client({ connectionString: url.toString() });
  client.on('error', ignore);
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

// The name of the drive database of a drive code (the rule of @prb/db).
function driveDb(code: string): string {
  return `prb_drive_${code}`;
}

async function driveDatabases(): Promise<string[]> {
  return asAdmin('postgres', async (c) => {
    const result = await c.query<{ datname: string }>(
      "select datname from pg_database where datname like 'prb\\_drive\\_%' order by datname",
    );
    return result.rows.map((row) => row.datname);
  });
}

export const test = base.extend<{ apply: Apply }>({
  apply: async ({ drives }, use) => {
    // The drives of drives/ have their drive databases after the first seed.
    await drives.seedD4();
    for (const database of await driveDatabases()) {
      await asAdmin(database, async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query('delete from public.application_draft');
        await c.query('delete from public.application_draft_pdf');
        // R1-16 P18: each test starts with no application and with the number WC240000001.
        await c.query('delete from public.summary_outbox');
        // R1-17: the documents and the messages of an application go first (foreign keys).
        await c.query('delete from public.application_document');
        await c.query('delete from public.application_message');
        await c.query('delete from public.application');
        await c.query('alter sequence public.application_no_seq restart with 1');
      });
    }
    const apply: Apply = {
      draft: (page, code = DBW) =>
        page.request.post(APP(code), { headers: { origin: ORIGIN }, data: {} }),
      save: (page, section, version, values, code = DBW) =>
        page.request.put(`${APP(code)}/sections/${section}`, {
          headers: { origin: ORIGIN },
          data: { version, values },
        }),
      draftCounts: (code = DBW) =>
        asAdmin(driveDb(code), async (c) => {
          const result = await c.query<{ drafts: string; events: string }>(
            'select (select count(*) from public.application_draft)::text as drafts, (select count(*) from public.audit_event)::text as events',
          );
          const row = result.rows[0];
          return { drafts: Number(row?.drafts), events: Number(row?.events) };
        }),
      draftRows: (code = DBW) =>
        asAdmin(driveDb(code), async (c) => {
          const result = await c.query<Row>('select * from public.application_draft order by id');
          return result.rows;
        }),
      driveEvents: (action, code = DBW) =>
        asAdmin(driveDb(code), async (c) => {
          const result = await c.query<Row>(
            'select * from public.audit_event where action = $1 order by id',
            [action],
          );
          return result.rows;
        }),
    };
    await use(apply);
  },
});
