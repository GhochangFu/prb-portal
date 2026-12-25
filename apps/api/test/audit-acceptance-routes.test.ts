// The inventory of the audit acceptance test (R1-36): the catalog has each function of the portal.
// The routes come from the running apps, the jobs and the commands from the source, so a later
// item that adds a function must say here what the audit log shows for it.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { P1, useAccountWorld } from './account-world.js';
import { CATALOG, PROCESSES, type UnloggedEntry } from './audit-acceptance-catalog.js';
import { routesOf } from './helpers.js';
import { useStaffWorld } from './staff-world.js';

const REPO = new URL('../../../', import.meta.url);

function keysOf(record: Record<string, unknown>, prefix: string): string[] {
  return Object.keys(record)
    .filter((key) => key.startsWith(prefix))
    .sort();
}

function catalogRoutes(...parts: string[]): string[] {
  return Object.keys(CATALOG)
    .filter((route) => parts.some((part) => route.includes(` ${part}`)))
    .sort();
}

// The probe routes are in the test apps only.
function productRoutes(routes: string[]): string[] {
  return routes.filter((route) => !/\/(probe|test-session)(\/|$)/.test(route));
}

describe('the routes of the candidate group and of the OTP service', () => {
  const world = useAccountWorld();

  it('TC-R1-36-01 (a) the catalog has each route of the candidate group and of the OTP service', async () => {
    const w = world();
    const c = await w.c();
    const o = await w.o();
    const otp = productRoutes(routesOf(o.app));
    expect(otp).toContain('POST /candidate/v1/otp/request');
    const all = new Set([...productRoutes(routesOf(c.app)), ...otp]);
    expect([...all].sort()).toEqual(catalogRoutes('/candidate/v1/', '/health'));
  });

  it('TC-R1-36-01 (c) a route with no function answers not_found', async () => {
    const w = world();
    const c = await w.c();
    await w.seedA1();
    const cookie = await w.login(c, '9876500001', P1);
    const refused = Object.entries(CATALOG).filter(([, entry]) => entry.kind === 'refused');
    expect(refused.length).toBeGreaterThan(0);
    const answers: string[] = [];
    for (const [route] of refused) {
      const [method = '', path = ''] = route.split(' ');
      const url = path.replace(/:\w+/g, 'x');
      const res = await c.send(method.toLowerCase() as 'get', url, { cookie });
      const { error } = JSON.parse(res.text) as { error: string };
      answers.push(`${String(res.status)} ${error}`);
    }
    // A function with an unknown drive answers drive_not_found, not this code.
    expect([...new Set(answers)]).toEqual(['404 not_found']);
  });
});

describe('the routes of the admin group', () => {
  const world = useStaffWorld();

  it('TC-R1-36-01 (b) the catalog has each route of the admin group', async () => {
    const m = await world().m();
    const routes = productRoutes(routesOf(m.app));
    expect(routes).toContain('GET /admin/v1/audit/events');
    expect(routes).toEqual(catalogRoutes('/admin/v1/', '/health'));
  });
});

describe('the jobs, the commands and the misses', () => {
  it('TC-R1-36-02 (a) the catalog has each job of the worker', () => {
    const source = readFileSync(new URL('apps/worker/src/queues.ts', REPO), 'utf8');
    const names = [...source.matchAll(/export const \w+_JOBS = \{([^}]*)\}/g)].flatMap((match) =>
      [...(match[1] ?? '').matchAll(/'([a-z-]+)'/g)].map((name) => name[1] ?? ''),
    );
    expect(names).toContain('audit-link');
    // 3 jobs have their name in another file: the anchor, the send of a message and the ping.
    // The recorder is a process of its own (R1-108).
    names.push('audit-anchor', 'notification-send', 'system-ping', 'recorder');
    expect(keysOf(PROCESSES, 'job ')).toEqual(names.map((name) => `job ${name}`).sort());
  });

  it('TC-R1-36-02 (b) the catalog has each package with a command line tool', () => {
    const packages = readdirSync(new URL('packages', REPO)).filter((name) =>
      existsSync(new URL(`packages/${name}/src/cli.ts`, REPO)),
    );
    expect(packages).toContain('staff');
    const inCatalog = keysOf(PROCESSES, 'command ').map((key) => key.split(' ')[1]);
    expect([...new Set(inCatalog)]).toEqual(packages.sort());
  });

  it('TC-R1-36-03 each function with no event has a reason and a decision or an owner question', () => {
    const unlogged = Object.entries({ ...CATALOG, ...PROCESSES }).filter(
      (one): one is [string, UnloggedEntry] => one[1].kind === 'unlogged',
    );
    expect(unlogged.length).toBeGreaterThan(0);
    for (const [name, { why, decision }] of unlogged) {
      expect(why.length, name).toBeGreaterThan(10);
      expect(decision, name).toMatch(/^(Q\d|design §|README|R1-\d+|no data|no change)/);
    }
  });
});
