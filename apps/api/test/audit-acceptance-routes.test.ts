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

const PACKAGES = readdirSync(new URL('packages', REPO)).sort();
// Words of the command line tools that are not a command: types, states and adapters.
const NO_COMMAND = ['string', 'ok', 'fake', 'memory'];

const text = (file: string): string => readFileSync(new URL(file, REPO), 'utf8');

function sourceFiles(folder: string): string[] {
  if (!existsSync(new URL(folder, REPO))) return [];
  return readdirSync(new URL(folder, REPO), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => `${folder}/${file}`)
    .sort();
}

function wordsOf(source: string, pattern: RegExp): string[] {
  return [...source.matchAll(pattern)].map((match) => match[1] ?? '');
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
    const queues = text('apps/worker/src/queues.ts');
    const names = [...queues.matchAll(/export const \w+_JOBS = \{([^}]*)\}/g)].flatMap((match) =>
      wordsOf(match[1] ?? '', /'([a-z-]+)'/g),
    );
    expect(names).toContain('audit-link');
    // The jobs with a name in another file.
    const files = ['apps/worker/src', ...PACKAGES.map((name) => `packages/${name}/src`)].flatMap(
      sourceFiles,
    );
    const others = files.flatMap((file) => [
      ...wordsOf(text(file), /export const \w+_JOB = '([^']+)'/g),
      ...(file.includes('/processors/') ? wordsOf(text(file), /case '([^']+)'/g) : []),
    ]);
    // R1-153, R1-155: the API adds `draft-pdf` and `application-pdf`, so these names are constants of
    // @prb/documents.
    expect(others.sort()).toEqual([
      'application-pdf',
      'audit-anchor',
      'draft-pdf',
      'send',
      'system.ping',
    ]);
    // The names of the last 2 say nothing alone. The recorder is a process of its own (R1-108).
    names.push(
      'application-pdf',
      'audit-anchor',
      'draft-pdf',
      'notification-send',
      'system-ping',
      'recorder',
    );
    expect(keysOf(PROCESSES, 'job ')).toEqual(names.map((name) => `job ${name}`).sort());

    // A new consumer of a queue needs a job here too.
    const workers = files.filter((file) => /new Worker\(/.test(text(file)));
    expect(workers).toEqual([
      'apps/worker/src/documents.ts',
      'apps/worker/src/worker.ts',
      'packages/drive-config/src/recorder/run.ts', // a thread of the recorder, no queue
      'packages/files/src/test-support/jpeg.ts', // a thread of the tests, no queue
      'packages/notify/src/worker.ts',
    ]);
  });

  it('TC-R1-36-02 (b) the catalog has each command of each package with a command line tool', () => {
    const packages = PACKAGES.filter((name) =>
      existsSync(new URL(`packages/${name}/src/cli.ts`, REPO)),
    );
    expect(packages).toContain('staff');
    // The words that the tool compares with its arguments. A new word is a command or a new line
    // of NO_COMMAND.
    const inSource = packages.flatMap((name) =>
      wordsOf(
        text(`packages/${name}/src/run-cli.ts`),
        /(?:case|===|!==|^const [A-Z_]+ =) '([a-z][a-z0-9-]*)'/gm,
      )
        .filter((word) => !NO_COMMAND.includes(word))
        .map((word) => `${name} ${word}`),
    );
    const inCatalog = keysOf(PROCESSES, 'command ').flatMap((key) => {
      const [, name = '', ...words] = key.split(' ');
      return words.map((word) => `${name} ${word}`);
    });
    expect([...new Set(inSource)].sort()).toEqual([...new Set(inCatalog)].sort());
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
