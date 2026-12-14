// The server routes of the audit log (R1-28 Task 12): the export route streams the CSV of the
// admin group and checks the permission, each audit page has the security headers, a request with
// no session goes to the sign-in page, and the read events have the address and the device of the
// browser. Each test starts with audit.reset() and ends with it too (audit-world.ts).
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expectNotInText } from '../helpers';
import { auditWorld } from './audit-world';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, NEXT_PORT, UA } from './ports';
import { STAFF_COOKIE } from './world';

const NO_REDIRECT = { maxRedirects: 0 };
const R4_CONSOLE = 'from=2026-12-08T11:30:00.000%2B05:30&to=2026-12-08T15:30:00.000%2B05:30';
const R4 = 'from=2026-12-08T06:00:00.000Z&to=2026-12-08T10:00:00.000Z';
const FILE = 'audit-central-20261208T060000Z-20261208T100000Z.csv';
const AUDIT_API = '/admin/v1/audit';

test.afterEach(async ({ world }) => {
  await auditWorld(world).reset();
});

async function staffToken(request: APIRequestContext): Promise<string> {
  const cookie = (await request.storageState()).cookies.find((item) => item.name === STAFF_COOKIE);
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie.value;
}

function location(res: APIResponse): string {
  return new URL(res.headers().location ?? '', E2E_ORIGIN).toString().slice(E2E_ORIGIN.length);
}

test('TC-R1-28-68: the export route streams the CSV of M and checks the permission', async ({
  request,
  world,
  playwright,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await world.seed('PA1');
  await audit.seedAE();
  await world.logIn({ request }, 'SA1');

  const res = await request.get(`/audit-log/export?db=central&${R4_CONSOLE}`, NO_REDIRECT);
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers['content-type']).toBe('text/csv; charset=utf-8');
  expect(headers['content-disposition']).toBe(`attachment; filename="${FILE}"`);
  expect(headers['cache-control']).toContain('no-store');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['transfer-encoding']).toBe('chunked');
  const body = await res.body();
  const fromM = await request.get(`${AUDIT_API}/export?db=central&${R4}`, NO_REDIRECT);
  expect(fromM.status()).toBe(200);
  expect(body.equals(await fromM.body())).toBe(true);
  expect(body.toString('utf8')).toContain('staff.role_change');

  // The stream of next start itself (the one-origin proxy copies the headers as they are).
  const direct = await fetch(
    `http://127.0.0.1:${String(NEXT_PORT)}/audit-log/export?db=central&${R4_CONSOLE}`,
    { headers: { cookie: `${STAFF_COOKIE}=${await staffToken(request)}`, 'user-agent': UA } },
  );
  expect(direct.status).toBe(200);
  expect(direct.headers.get('content-length')).toBeNull();
  expect(Buffer.from(await direct.arrayBuffer()).equals(body)).toBe(true);

  const pa1 = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    await world.logIn({ request: pa1 }, 'PA1');
    const denied = await pa1.get(`/audit-log/export?db=central&${R4_CONSOLE}`, NO_REDIRECT);
    expect(denied.status()).toBe(403);
    const text = await denied.text();
    expect(text).toContain('You do not have access to this page');
    expect(text).not.toContain('id,recorded_at');
  } finally {
    await pa1.dispose();
  }

  const exportsBefore = (await world.mRequests()).filter((line) =>
    line.path.startsWith(`${AUDIT_API}/export`),
  ).length;
  const bad = await request.get(`/audit-log/export?db=kpsi26;drop&${R4_CONSOLE}`, NO_REDIRECT);
  expect(bad.status()).toBe(400);
  expect(await bad.text()).toContain('The filter is not valid. Check the values and try again.');
  const exportsAfter = (await world.mRequests()).filter((line) =>
    line.path.startsWith(`${AUDIT_API}/export`),
  ).length;
  expect(exportsAfter).toBe(exportsBefore);
});

test('TC-R1-28-69: each audit page has the security headers', async ({ request, world }) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await world.logIn({ request }, 'SA1');
  for (const path of ['/audit-log', '/audit-log/event?db=central&id=102', '/audit-log/chains']) {
    const res = await request.get(path, NO_REDIRECT);
    expect(res.status(), path).toBe(200);
    const headers = res.headers();
    expect(headers['cache-control'], path).toContain('no-store');
    expect(headers['x-frame-options'], path).toBe('DENY');
    const csp = headers['content-security-policy'] ?? '';
    const scriptSrc =
      csp
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith('script-src ')) ?? '';
    expect(scriptSrc, path).toMatch(/'nonce-/);
    expect(scriptSrc, path).not.toContain("'unsafe-inline'");
    const cookies = res
      .headersArray()
      .filter((header) => header.name.toLowerCase() === 'set-cookie');
    expect(cookies, path).toEqual([]);
  }
});

test('TC-R1-28-70: an audit page with no session goes to the sign-in page', async ({
  world,
  playwright,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  const counts = await world.auditCounts();
  const anonymous = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    for (const path of [
      '/audit-log?db=kpsi26',
      '/audit-log/event?db=central&id=102',
      '/audit-log/export?db=central',
      '/audit-log/chains',
    ]) {
      const res = await anonymous.get(path, NO_REDIRECT);
      expect(res.status(), path).toBe(303);
      expect(location(res), path).toBe(`/sign-in?returnTo=${encodeURIComponent(path)}`);
      const text = await res.text();
      expect(text, path).not.toContain('staff.role_change');
      expect(text, path).not.toContain('203.0.113.');
    }
  } finally {
    await anonymous.dispose();
  }
  const auditRequests = (await world.mRequests()).filter((line) => line.path.startsWith(AUDIT_API));
  expect(auditRequests).toEqual([]);
  expect(await world.auditCounts()).toEqual(counts);
});

test('TC-R1-28-89: the read events have the IP address and the device of the browser', async ({
  request,
  world,
}) => {
  const audit = auditWorld(world);
  await audit.reset();
  await world.seed('SA1');
  await audit.seedAE();
  await world.logIn({ request }, 'SA1');
  const cookie = `${STAFF_COOKIE}=${await staffToken(request)}`;
  // The trusted proxy hop in front of the console (as TC-R1-24-70): the request goes to next
  // start with the X-Forwarded-For of the hop.
  const direct = (path: string, forwardedFor: string): Promise<Response> =>
    fetch(`http://127.0.0.1:${String(NEXT_PORT)}${path}`, {
      headers: { cookie, 'user-agent': UA, 'x-forwarded-for': forwardedFor },
      redirect: 'manual',
    });

  for (const forwardedFor of ['203.0.113.7', '198.51.100.9, 203.0.113.7']) {
    const before = {
      list: (await world.auditEvents('audit.list_read')).length,
      export: (await world.auditEvents('audit.export')).length,
    };
    const list = await direct('/audit-log?db=central', forwardedFor);
    expect(list.status, forwardedFor).toBe(200);
    await list.text();
    const file = await direct('/audit-log/export?db=central', forwardedFor);
    expect(file.status, forwardedFor).toBe(200);
    await file.arrayBuffer();
    const lists = await world.auditEvents('audit.list_read');
    const exports = await world.auditEvents('audit.export');
    expect(lists.length, forwardedFor).toBe(before.list + 1);
    expect(exports.length, forwardedFor).toBe(before.export + 1);
    for (const event of [lists.at(-1), exports.at(-1)]) {
      expect(event, forwardedFor).toMatchObject({ ip: '203.0.113.7', device: UA });
    }
  }

  // (c) A last entry that is not an IP address.
  const counts = await world.auditCounts();
  for (const path of ['/audit-log?db=central', '/audit-log/export?db=central']) {
    const bad = await direct(path, "1.2.3.4'; drop table audit_event--");
    expect(bad.status, path).toBe(400);
    await bad.body?.cancel();
  }
  const table = await world.central((client) =>
    client.query<{ name: string | null }>("select to_regclass('public.audit_event')::text as name"),
  );
  expect(table.rows[0]?.name).toBe('audit_event');
  expect(await world.auditCounts()).toEqual(counts);
  expect((await world.mRequests()).some((line) => line.status === 500)).toBe(false);
  const logs = JSON.stringify(await world.mLog()) + (await world.consoleLog()).join('\n');
  expectNotInText(logs, '42601');
  expectNotInText(logs, 'syntax error');
});
