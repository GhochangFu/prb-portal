// The server routes of the duplicate pages through the console (R1-26 Task 13): the session end,
// the headers, the form route that trusts no ID, action or field of the browser, the permission
// check of the admin group, the address and the device in the audit events, the reason rules, 2
// actions at the same time, a form sent 2 times, the idle session, the errors with no detail, a
// reason with HTML and SQL text, and the log lines with no candidate value. The tests use request
// contexts of the console origin (no browser). Each test starts with dup.reset() and ends with it
// too (duplicate-world.ts).
import type { APIRequestContext, APIResponse } from '@playwright/test';
import { expectNotInText } from '../helpers';
import {
  DUPLICATES,
  R1,
  RB,
  T26,
  U1,
  UL1,
  duplicateWorld,
  type DuplicateE2e,
  type SeedCandidate,
} from './duplicate-world';
import { TECHNICAL } from './duplicate-pages';
import { expect, test } from './fixtures';
import { E2E_ORIGIN, NEXT_PORT, UA } from './ports';
import { STAFF_COOKIE, type Row, type SeedName, type World } from './world';

test.afterEach(async ({ world, playwright }) => {
  await duplicateWorld(world, playwright).reset();
});

const NO_REDIRECT = { maxRedirects: 0 };
const NO_ACCESS = 'You do not have access to this page';
const ENTER_REASON = 'Enter the reason';
const TOO_LONG = 'The reason must be 1000 characters or fewer';
const SELECT_CODE = 'Select a reason code';
const ENDED_TEXT = 'Your session has ended. Sign in again.';

type Playwright = Parameters<Parameters<typeof test>[2]>[0]['playwright'];

// A request context of the console origin with the session of `name` (seeded when it is not).
async function session(
  world: World,
  playwright: Playwright,
  name: SeedName,
): Promise<APIRequestContext> {
  try {
    world.seeded(name);
  } catch {
    await world.seed(name);
  }
  const context = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  await world.logIn({ request: context }, name);
  return context;
}

async function cookieOf(context: APIRequestContext): Promise<string> {
  const cookie = (await context.storageState()).cookies.find((item) => item.name === STAFF_COOKIE);
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie.value;
}

function location(res: APIResponse): string {
  return new URL(res.headers().location ?? '', E2E_ORIGIN).toString().slice(E2E_ORIGIN.length);
}

/** The form token of each action form of the HTML (key: the hidden value of `action`). */
function tokensOf(html: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  const pattern =
    /name="action" value="([a-z]+)"\/?><input type="hidden" name="token" value="([^"]+)"/g;
  for (const match of html.matchAll(pattern)) {
    const [, action, token] = match;
    if (action !== undefined && token !== undefined) tokens[action] = token;
  }
  return tokens;
}

// The pair page of the entry and its form tokens.
async function pairTokens(context: APIRequestContext, id: string): Promise<Record<string, string>> {
  const res = await context.get(`/duplicates/${id}`, NO_REDIRECT);
  expect(res.status(), `GET /duplicates/${id}`).toBe(200);
  return tokensOf(await res.text());
}

// 1 POST of the form to the act route of the path (no redirect is followed).
function act(
  context: APIRequestContext,
  path: string,
  fields: Record<string, string>,
  headers: Record<string, string> = {},
): Promise<APIResponse> {
  return context.post(`/duplicates/${path}/act`, {
    form: fields,
    headers: { origin: E2E_ORIGIN, ...headers },
    ...NO_REDIRECT,
  });
}

// The text of a <dd> after the <dt> of the term in the HTML (the first one).
function termValue(html: string, term: string): string | undefined {
  // String search, not a RegExp made from a value (semgrep detect-non-literal-regexp).
  const dt = /<dt[^>]*>/g;
  for (let found = dt.exec(html); found !== null; found = dt.exec(html)) {
    const start = found.index + found[0].length;
    if (!html.startsWith(`${term}</dt>`, start)) continue;
    const rest = html.slice(start + term.length + '</dt>'.length);
    const dd = /^<dd[^>]*>(.*?)<\/dd>/.exec(rest);
    return dd?.[1]?.replace(/<[^>]+>/g, '');
  }
  return undefined;
}

// The audit events of the action with the object ID in the running test.
async function eventsOf(world: World, action: string, objectId: string): Promise<Row[]> {
  return (await world.auditEvents(action)).filter((event) => event.object_id === objectId);
}

// The M requests of the path that start with the text and have the method.
async function callsTo(world: World, method: string, path: string): Promise<number> {
  return (await world.mRequests()).filter(
    (line) => line.method === method && line.path.startsWith(path),
  ).length;
}

// A new pair of 2 new candidates (n makes the mobile numbers unique).
async function newPair(dup: DuplicateE2e, n: number): Promise<[SeedCandidate, SeedCandidate]> {
  const x = await dup.candidate({
    name: `ROUND ${String(n).padStart(3, '0')} X`,
    dateOfBirth: '2001-02-03',
    mobile: `98770${String(2 * n).padStart(5, '0')}`,
  });
  const y = await dup.candidate({
    name: `ROUND ${String(n).padStart(3, '0')} Y`,
    dateOfBirth: '2001-02-03',
    mobile: `98770${String(2 * n + 1).padStart(5, '0')}`,
  });
  return [x, y];
}

test('TC-R1-26-38 a request with no session goes to the sign-in and reaches no duplicate route of M', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q, a } = await dup.fq();
  const counts = await world.auditCounts();
  const before = await callsTo(world, 'GET', DUPLICATES);
  const beforePost = await callsTo(world, 'POST', DUPLICATES);

  const anonymous = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  const bodies: string[] = [];
  try {
    const list = await anonymous.get('/duplicates?status=open&drive=kpsi26&age=7', NO_REDIRECT);
    expect(list.status()).toBe(303);
    expect(location(list)).toBe(
      '/sign-in?returnTo=%2Fduplicates%3Fstatus%3Dopen%26drive%3Dkpsi26%26age%3D7',
    );
    bodies.push(await list.text());
    const pair = await anonymous.get(`/duplicates/${q.Q1}`, NO_REDIRECT);
    expect(pair.status()).toBe(303);
    expect(location(pair)).toBe(`/sign-in?returnTo=%2Fduplicates%2F${q.Q1}`);
    bodies.push(await pair.text());
    const post = await act(anonymous, q.Q1, { action: 'confirm', reason: R1, token: 'x' });
    expect(post.status()).toBe(303);
    expect(location(post)).toBe(`/sign-in/ended?returnTo=%2Fduplicates%2F${q.Q1}`);
    bodies.push(await post.text());
  } finally {
    await anonymous.dispose();
  }

  // (b) A session cookie that is not a session.
  const res = await fetch(`${E2E_ORIGIN}/duplicates`, {
    headers: { cookie: `${STAFF_COOKIE}=abc`, 'user-agent': UA },
    redirect: 'manual',
  });
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe('/sign-in?returnTo=%2Fduplicates&notice=session-ended');
  const cleared = res.headers.getSetCookie().find((value) => value.startsWith(`${STAFF_COOKIE}=`));
  expect(cleared).toBeDefined();
  expect(cleared).toMatch(new RegExp(`^${STAFF_COOKIE}=;`));
  expect(cleared).toContain('Max-Age=0');
  bodies.push(await res.text());
  const signIn = await fetch(`${E2E_ORIGIN}/sign-in?returnTo=%2Fduplicates&notice=session-ended`, {
    headers: { 'user-agent': UA },
  });
  expect(await signIn.text()).toContain(ENDED_TEXT);

  for (const body of bodies) {
    for (const account of a) {
      expectNotInText(body, account.name);
      expectNotInText(body, account.registrationNo);
    }
  }
  expect(await callsTo(world, 'GET', DUPLICATES)).toBe(before);
  expect(await callsTo(world, 'POST', DUPLICATES)).toBe(beforePost);
  expect((await dup.entryRow(q.Q1))?.status).toBe('open');
  expect(await world.auditCounts()).toEqual(counts);
});

test('TC-R1-26-39 each answer has no-store, and the pages have the CSP and X-Frame-Options', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const pu4 = await session(world, playwright, 'PU4');
  try {
    const answers: [string, APIResponse][] = [];
    for (const path of ['/duplicates', `/duplicates/${q.Q1}`]) {
      const res = await pu4.get(path, NO_REDIRECT);
      expect(res.status(), path).toBe(200);
      answers.push([path, res]);
      const headers = res.headers();
      expect(headers['x-frame-options'], path).toBe('DENY');
      const scriptSrc =
        (headers['content-security-policy'] ?? '')
          .split(';')
          .map((part) => part.trim())
          .find((part) => part.startsWith('script-src ')) ?? '';
      expect(scriptSrc, path).toMatch(/'nonce-/);
      expect(scriptSrc, path).not.toContain("'unsafe-inline'");
    }
    const tokens = await pairTokens(pu4, q.Q2);
    const post = await act(pu4, q.Q2, {
      action: 'confirm',
      token: tokens.confirm ?? '',
      reason: R1,
    });
    expect(post.status()).toBe(303);
    expect(location(post)).toBe(`/duplicates/${q.Q2}?notice=confirmed`);
    answers.push(['POST', post]);
    for (const [path, res] of answers) {
      expect(res.headers()['cache-control'], path).toContain('no-store');
      const cookies = res
        .headersArray()
        .filter((header) => header.name.toLowerCase() === 'set-cookie');
      expect(cookies, path).toEqual([]);
    }
  } finally {
    await pu4.dispose();
  }
});

test('TC-R1-26-40 the route trusts no ID, action or field of the browser', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q, a } = await dup.fq();
  const a5 = a[4];
  if (a5 === undefined) throw new Error('no account a5');
  const pu4 = await session(world, playwright, 'PU4');
  const sa1 = await session(world, playwright, 'SA1');
  try {
    const tokens = await pairTokens(pu4, q.Q1);
    const tc = tokens.confirm ?? '';
    const tr = tokens.refuse ?? '';
    expect(tc).not.toBe('');
    expect(tr).not.toBe('');
    const rowsOfA5 = [await dup.entryRow(q.Q3), await dup.entryRow(q.Q8)];
    const decisions = await callsTo(world, 'POST', DUPLICATES);
    const mark = (await world.mRequests()).length;

    const refused: [string, APIRequestContext, string, Record<string, string>, number][] = [
      ['a', pu4, q.Q1, { action: 'confirm', token: tr }, 403],
      ['b', pu4, q.Q1, { action: 'unlink', token: tc }, 403],
      ['c', pu4, q.Q1, { action: 'merge', token: tc }, 404],
      ['d', pu4, q.Q2, { action: 'confirm', token: tc }, 403],
      ['e', pu4, 'abc', { action: 'confirm', token: tc }, 404],
      ['f', pu4, q.Q1, { action: 'confirm' }, 403],
      ['g', sa1, q.Q1, { action: 'confirm', token: tc }, 403],
    ];
    for (const [step, context, path, fields, status] of refused) {
      const res = await act(context, path, { ...fields, reason: R1 });
      expect(res.status(), step).toBe(status);
      const text = await res.text();
      if (status === 403) expect(text, step).toContain(NO_ACCESS);
      for (const detail of TECHNICAL)
        expect(text.includes(detail), `${step} ${detail}`).toBe(false);
    }
    expect(await callsTo(world, 'POST', DUPLICATES)).toBe(decisions);
    expect((await dup.entryRow(q.Q1))?.status).toBe('open');
    expect((await dup.entryRow(q.Q2))?.status).toBe('open');

    // (h) The extra fields of the browser go nowhere.
    const res = await act(pu4, q.Q1, {
      action: 'confirm',
      token: tc,
      reason: R1,
      accountA: a5.id,
      status: 'open',
      decidedBy: world.seeded('SA1').id,
      decision: 'not_duplicate',
    });
    expect(res.status()).toBe(303);
    expect(location(res)).toBe(`/duplicates/${q.Q1}?notice=confirmed`);
    const calls = (await world.mRequests())
      .slice(mark)
      .filter((line) => line.method === 'POST' && line.path.startsWith(DUPLICATES));
    expect(calls.map((line) => line.path)).toEqual([`${DUPLICATES}/${q.Q1}/decision`]);
    const entry = await dup.entryRow(q.Q1);
    expect(entry?.status).toBe('duplicate');
    expect(entry?.decided_by).toBe(world.seeded('PU4').id);
    expect(entry?.decision_reason).toBe(R1);
    const link = await dup.linkRow(q.Q1);
    expect([link?.account_a, link?.account_b]).toEqual([entry?.account_a, entry?.account_b]);
    expect([link?.account_a, link?.account_b]).not.toContain(a5.id);
    expect([await dup.entryRow(q.Q3), await dup.entryRow(q.Q8)]).toEqual(rowsOfA5);
  } finally {
    await pu4.dispose();
    await sa1.dispose();
  }
});

test('TC-R1-26-41 a revoked grant and a changed role stop a prepared form', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const pu4 = await session(world, playwright, 'PU4');
  const pa1 = await session(world, playwright, 'PA1');
  try {
    const tc = (await pairTokens(pu4, q.Q1)).confirm ?? '';
    const tu = (await pairTokens(pa1, q.Q7)).unlink ?? '';
    expect(tc).not.toBe('');
    expect(tu).not.toBe('');
    const mark = (await world.mRequests()).length;

    await dup.revokeDuplicateCheck('PU4');
    const confirm = await act(pu4, q.Q1, { action: 'confirm', token: tc, reason: R1 });
    expect(confirm.status()).toBe(403);
    expect(await confirm.text()).toContain(NO_ACCESS);

    const sa1 = await session(world, playwright, 'SA1');
    try {
      const change = await sa1.put(`/admin/v1/staff/${world.seeded('PA1').id}/role`, {
        headers: { origin: E2E_ORIGIN },
        data: { role: 'prb_user', reason: 'R1-26 test: the role changes' },
      });
      expect(change.status()).toBe(200);
    } finally {
      await sa1.dispose();
    }
    const unlink = await act(pa1, q.Q7, { action: 'unlink', token: tu, ...UL1 });
    expect(unlink.status()).toBe(403);
    expect(await unlink.text()).toContain(NO_ACCESS);

    const statuses = (await world.mRequests())
      .slice(mark)
      .filter((line) => line.method === 'POST' && line.path.startsWith(DUPLICATES))
      .map((line) => line.status);
    expect(statuses).toEqual([403, 403]);
    expect((await dup.entryRow(q.Q1))?.status).toBe('open');
    expect((await dup.linkRow(q.Q7))?.unlinked_at).toBeNull();
    expect(await eventsOf(world, 'duplicate.decide', q.Q1)).toEqual([]);
    expect(await eventsOf(world, 'duplicate.unlink', q.Q7)).toEqual([]);
  } finally {
    await pu4.dispose();
    await pa1.dispose();
  }
});

test('TC-R1-26-42 the audit event has the address and the device of the staff member', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const pu4 = await session(world, playwright, 'PU4');
  try {
    const cookie = `${STAFF_COOKIE}=${await cookieOf(pu4)}`;
    // The trusted proxy hop in front of the console (as TC-R1-28-89): the request goes to next
    // start with the X-Forwarded-For of the hop.
    const direct = (path: string, forwardedFor: string, form?: Record<string, string>) =>
      fetch(`http://127.0.0.1:${String(NEXT_PORT)}${path}`, {
        method: form === undefined ? 'GET' : 'POST',
        headers: {
          cookie,
          'user-agent': UA,
          'x-forwarded-for': forwardedFor,
          origin: E2E_ORIGIN,
          ...(form === undefined ? {} : { 'content-type': 'application/x-www-form-urlencoded' }),
        },
        ...(form === undefined ? {} : { body: new URLSearchParams(form).toString() }),
        redirect: 'manual',
      });
    const changesOf = (eventId: unknown) =>
      world.central(
        async (c) =>
          (
            await c.query<{ table_name: string; operation: string }>(
              'select c.table_name, c.operation from audit_change c join audit_event e on e.txid = c.txid where e.id = $1::bigint order by c.id',
              [eventId],
            )
          ).rows,
      );

    // (a)
    const tokens1 = await pairTokens(pu4, q.Q1);
    const first = await direct(`/duplicates/${q.Q1}/act`, '203.0.113.7', {
      action: 'confirm',
      token: tokens1.confirm ?? '',
      reason: R1,
    });
    expect(first.status).toBe(303);
    await first.body?.cancel();
    const [confirmed] = await eventsOf(world, 'duplicate.decide', q.Q1);
    expect(confirmed).toMatchObject({
      actor_id: world.seeded('PU4').id,
      actor_role: 'prb_user',
      ip: '203.0.113.7',
      device: UA,
      object_id: q.Q1,
      old_value: { status: 'open' },
      new_value: { status: 'duplicate' },
      reason: R1,
    });
    // R1-68 (central 0021): the new link makes 1 work row of the hold re-check for each account.
    expect(await changesOf(confirmed?.id)).toEqual([
      { table_name: 'duplicate_entry', operation: 'UPDATE' },
      { table_name: 'candidate_link', operation: 'INSERT' },
      { table_name: 'hold_check_work', operation: 'INSERT' },
      { table_name: 'hold_check_work', operation: 'INSERT' },
    ]);

    // (b)
    const tokens2 = await pairTokens(pu4, q.Q2);
    const second = await direct(`/duplicates/${q.Q2}/act`, '198.51.100.9, 203.0.113.7', {
      action: 'refuse',
      token: tokens2.refuse ?? '',
      reason: R1,
    });
    expect(second.status).toBe(303);
    await second.body?.cancel();
    const [refused] = await eventsOf(world, 'duplicate.decide', q.Q2);
    expect(refused).toMatchObject({ ip: '203.0.113.7', new_value: { status: 'not_duplicate' } });
    expect(await changesOf(refused?.id)).toEqual([
      { table_name: 'duplicate_entry', operation: 'UPDATE' },
    ]);

    // (c) A last entry that is not an IP address.
    const tokens3 = await pairTokens(pu4, q.Q3);
    const bad = await direct(`/duplicates/${q.Q3}/act`, "1.2.3.4'; drop table duplicate_entry--", {
      action: 'confirm',
      token: tokens3.confirm ?? '',
      reason: R1,
    });
    expect(bad.status).toBe(400);
    await bad.body?.cancel();
    expect((await dup.entryRow(q.Q3))?.status).toBe('open');
    expect((await world.mRequests()).some((line) => (line.status ?? 0) >= 500)).toBe(false);
    const logs = [
      ...(await world.mLog()).map((line) => JSON.stringify(line)),
      ...(await world.consoleLog()),
    ];
    for (const line of logs) expect(line).not.toMatch(/syntax error|drop table/i);

    const list = await direct('/duplicates', '203.0.113.7');
    expect(list.status).toBe(200);
    await list.text();
    const read = (await world.auditEvents('duplicate.list_read')).at(-1);
    expect(read).toMatchObject({ ip: '203.0.113.7', device: UA });
  } finally {
    await pu4.dispose();
  }
});

test('TC-R1-26-43 the reason rules through the console', async ({ world, playwright }) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const pu4 = await session(world, playwright, 'PU4');
  const pa1 = await session(world, playwright, 'PA1');
  try {
    const tc = (await pairTokens(pu4, q.Q1)).confirm ?? '';
    const tu = (await pairTokens(pa1, q.Q7)).unlink ?? '';

    // A form error: 303 to the page with the error, which the page shows at its form.
    const formError = async (
      context: APIRequestContext,
      id: string,
      fields: Record<string, string>,
      form: string,
      message: string,
    ): Promise<void> => {
      const res = await act(context, id, fields);
      expect(res.status(), message).toBe(303);
      const target = location(res);
      expect(target.startsWith(`/duplicates/${id}?form=${form}&error=`), target).toBe(true);
      const page = await context.get(target, NO_REDIRECT);
      expect(page.status()).toBe(200);
      expect(await page.text()).toContain(message);
    };

    const decisions = await callsTo(world, 'POST', `${DUPLICATES}/${q.Q1}/decision`);
    for (const reason of ['', '   ', '\t\n ']) {
      await formError(pu4, q.Q1, { action: 'confirm', token: tc, reason }, 'confirm', ENTER_REASON);
    }
    await formError(
      pu4,
      q.Q1,
      { action: 'confirm', token: tc, reason: 'a'.repeat(1001) },
      'confirm',
      TOO_LONG,
    );
    expect(await callsTo(world, 'POST', `${DUPLICATES}/${q.Q1}/decision`)).toBe(decisions);

    // (e) 1000 code points of Bengali text.
    const bengali = 'কি'.repeat(500);
    const done = await act(pu4, q.Q1, { action: 'confirm', token: tc, reason: bengali });
    expect(location(done)).toBe(`/duplicates/${q.Q1}?notice=confirmed`);
    expect((await dup.entryRow(q.Q1))?.decision_reason).toBe(bengali);
    expect((await eventsOf(world, 'duplicate.decide', q.Q1))[0]?.reason).toBe(bengali);

    const unlinks = await callsTo(world, 'POST', `${DUPLICATES}/${q.Q7}/unlink`);
    await formError(
      pa1,
      q.Q7,
      { action: 'unlink', token: tu, reasonCode: '', reason: U1 },
      'unlink',
      SELECT_CODE,
    );
    expect(await callsTo(world, 'POST', `${DUPLICATES}/${q.Q7}/unlink`)).toBe(unlinks);
    // (g) The admin group owns the list of the codes.
    await formError(
      pa1,
      q.Q7,
      { action: 'unlink', token: tu, reasonCode: 'merge', reason: U1 },
      'unlink',
      SELECT_CODE,
    );
    const answers = (await world.mRequests()).filter(
      (line) => line.method === 'POST' && line.path === `${DUPLICATES}/${q.Q7}/unlink`,
    );
    expect(answers.map((line) => line.status)).toEqual([422]);
    await formError(
      pa1,
      q.Q7,
      { action: 'unlink', token: tu, reasonCode: 'other', reason: '' },
      'unlink',
      ENTER_REASON,
    );
    expect(await callsTo(world, 'POST', `${DUPLICATES}/${q.Q7}/unlink`)).toBe(unlinks + 1);
    expect((await dup.linkRow(q.Q7))?.unlinked_at).toBeNull();

    // (i) 1000 code points outside the BMP.
    const emoji = '😀'.repeat(1000);
    const unlinked = await act(pa1, q.Q7, {
      action: 'unlink',
      token: tu,
      reasonCode: 'other',
      reason: emoji,
    });
    expect(location(unlinked)).toBe(`/duplicates/${q.Q7}?notice=unlinked`);
    expect((await dup.linkRow(q.Q7))?.unlink_reason).toBe(emoji);
  } finally {
    await pu4.dispose();
    await pa1.dispose();
  }
});

test('TC-R1-26-44 2 decisions at the same time: 1 wins, the other gets the notice', async ({
  world,
  playwright,
}) => {
  test.setTimeout(180_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const ids: string[] = [];
  for (let n = 1; n <= 20; n += 1) {
    const [x, y] = await newPair(dup, n);
    ids.push(await dup.entry(x, y));
  }
  const pu4 = await session(world, playwright, 'PU4');
  const sa1 = await session(world, playwright, 'SA1');
  try {
    for (const id of ids) {
      const tc = (await pairTokens(pu4, id)).confirm ?? '';
      const tr = (await pairTokens(sa1, id)).refuse ?? '';
      const [confirm, refuse] = await Promise.all([
        act(pu4, id, { action: 'confirm', token: tc, reason: R1 }),
        act(sa1, id, { action: 'refuse', token: tr, reason: U1 }),
      ]);
      const targets = [location(confirm), location(refuse)];
      expect([confirm.status(), refuse.status()], id).toEqual([303, 303]);
      const confirmWon = targets[0] === `/duplicates/${id}?notice=confirmed`;
      expect(targets, id).toEqual(
        confirmWon
          ? [`/duplicates/${id}?notice=confirmed`, `/duplicates/${id}?notice=already-decided`]
          : [`/duplicates/${id}?notice=already-decided`, `/duplicates/${id}?notice=refused`],
      );
      expect(await eventsOf(world, 'duplicate.decide', id), id).toHaveLength(1);
      expect((await dup.linkRow(id)) !== undefined, id).toBe(confirmWon);
      const winner = confirmWon ? 'MOUMITA SEN' : 'RINA DAS';
      for (const context of [pu4, sa1]) {
        const html = await (await context.get(`/duplicates/${id}`, NO_REDIRECT)).text();
        expect(termValue(html, 'Decided by'), id).toBe(winner);
      }
    }
    expect((await world.mRequests()).some((line) => (line.status ?? 0) >= 500)).toBe(false);
  } finally {
    await pu4.dispose();
    await sa1.dispose();
  }
});

test('TC-R1-26-45 a form sent 2 times changes the pair 1 time', async ({ world, playwright }) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const pu4 = await session(world, playwright, 'PU4');
  const pa1 = await session(world, playwright, 'PA1');
  try {
    const confirm = { action: 'confirm', token: (await pairTokens(pu4, q.Q1)).confirm ?? '' };
    const first = await act(pu4, q.Q1, { ...confirm, reason: R1 });
    expect(location(first)).toBe(`/duplicates/${q.Q1}?notice=confirmed`);
    const again = await act(pu4, q.Q1, { ...confirm, reason: R1 });
    expect(location(again)).toBe(`/duplicates/${q.Q1}?notice=already-decided`);
    const html = await (await pu4.get(`/duplicates/${q.Q1}`, NO_REDIRECT)).text();
    expect(termValue(html, 'State')).toBe('Same person (linked)');
    expect(termValue(html, 'Decided by')).toBe('MOUMITA SEN');
    expect(html).not.toContain('name="token"');
    expect(await dup.linkRow(q.Q1)).toBeDefined();
    expect(await eventsOf(world, 'duplicate.decide', q.Q1)).toHaveLength(1);

    const unlink = { action: 'unlink', token: (await pairTokens(pa1, q.Q7)).unlink ?? '' };
    const once = await act(pa1, q.Q7, { ...unlink, ...UL1 });
    expect(location(once)).toBe(`/duplicates/${q.Q7}?notice=unlinked`);
    const twice = await act(pa1, q.Q7, { ...unlink, ...UL1 });
    expect(location(twice)).toBe(`/duplicates/${q.Q7}?notice=not-linked`);
    expect(await eventsOf(world, 'duplicate.unlink', q.Q7)).toHaveLength(1);
  } finally {
    await pu4.dispose();
    await pa1.dispose();
  }
});

test('TC-R1-26-46 2 unlinks at the same time: 1 wins', async ({ world, playwright }) => {
  test.setTimeout(180_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const ids: string[] = [];
  for (let n = 1; n <= 20; n += 1) {
    const [x, y] = await newPair(dup, n);
    ids.push(await dup.entry(x, y));
  }
  // PU4 links each pair through 1 session (20 sign-ins would meet the sign-in rate limit).
  const pu4 = await session(world, playwright, 'PU4');
  try {
    for (const id of ids) {
      const res = await pu4.post(`${DUPLICATES}/${id}/decision`, {
        headers: { origin: E2E_ORIGIN },
        data: { decision: 'duplicate', reason: R1 },
      });
      expect(res.status()).toBe(200);
    }
  } finally {
    await pu4.dispose();
  }
  const pa1 = await session(world, playwright, 'PA1');
  const sa1 = await session(world, playwright, 'SA1');
  const other = { reasonCode: 'wrong_decision', reason: 'Wrong confirm' };
  try {
    for (const id of ids) {
      const tPa1 = (await pairTokens(pa1, id)).unlink ?? '';
      const tSa1 = (await pairTokens(sa1, id)).unlink ?? '';
      const [byPa1, bySa1] = await Promise.all([
        act(pa1, id, { action: 'unlink', token: tPa1, ...UL1 }),
        act(sa1, id, { action: 'unlink', token: tSa1, ...other }),
      ]);
      expect([byPa1.status(), bySa1.status()], id).toEqual([303, 303]);
      const pa1Won = location(byPa1) === `/duplicates/${id}?notice=unlinked`;
      expect([location(byPa1), location(bySa1)], id).toEqual(
        pa1Won
          ? [`/duplicates/${id}?notice=unlinked`, `/duplicates/${id}?notice=not-linked`]
          : [`/duplicates/${id}?notice=not-linked`, `/duplicates/${id}?notice=unlinked`],
      );
      const winner: SeedName = pa1Won ? 'PA1' : 'SA1';
      const events = await eventsOf(world, 'duplicate.unlink', id);
      expect(events, id).toHaveLength(1);
      expect(events[0]?.actor_id, id).toBe(world.seeded(winner).id);
      const answer = await (pa1Won ? pa1 : sa1).get(`${DUPLICATES}/${id}`);
      expect(answer.status()).toBe(200);
      const { unlink } = (await answer.json()) as {
        unlink: { reasonCode: string; reason: string; unlinkedBy: { name: string } } | null;
      };
      expect(unlink, id).toEqual(
        expect.objectContaining({
          reasonCode: pa1Won ? UL1.reasonCode : other.reasonCode,
          reason: pa1Won ? UL1.reason : other.reason,
          unlinkedBy: { name: world.seeded(winner).name },
        }),
      );
    }
    expect((await world.mRequests()).some((line) => (line.status ?? 0) >= 500)).toBe(false);
  } finally {
    await pa1.dispose();
    await sa1.dispose();
  }
});

test('TC-R1-26-47 an idle session ends before the action', async ({
  world,
  playwright,
  control,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const pu4 = await session(world, playwright, 'PU4');
  try {
    const tc = (await pairTokens(pu4, q.Q1)).confirm ?? '';
    await control.clock(T26 + 901_000);
    const post = await act(pu4, q.Q1, { action: 'confirm', token: tc, reason: R1 });
    expect(post.status()).toBe(303);
    expect(location(post)).toBe(`/sign-in/ended?returnTo=%2Fduplicates%2F${q.Q1}`);
    const ended = await pu4.get(location(post), NO_REDIRECT);
    expect(ended.status()).toBe(303);
    expect(location(ended)).toBe(`/sign-in?returnTo=%2Fduplicates%2F${q.Q1}&notice=session-ended`);
    const cleared = ended
      .headersArray()
      .find(
        (header) =>
          header.name.toLowerCase() === 'set-cookie' && header.value.startsWith(`${STAFF_COOKIE}=`),
      );
    expect(cleared?.value).toContain('Max-Age=0');
    const signIn = await pu4.get(location(ended), NO_REDIRECT);
    expect(await signIn.text()).toContain(ENDED_TEXT);

    const list = await pu4.get('/duplicates?status=open', NO_REDIRECT);
    expect(list.status()).toBe(303);
    expect(location(list)).toBe('/sign-in?returnTo=%2Fduplicates%3Fstatus%3Dopen');
    expect((await dup.entryRow(q.Q1))?.status).toBe('open');
    expect(await eventsOf(world, 'duplicate.decide', q.Q1)).toEqual([]);
  } finally {
    await pu4.dispose();
  }
});

test('TC-R1-26-48 an error of the admin group gives a plain page with no detail', async ({
  world,
  playwright,
  control,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const pu4 = await session(world, playwright, 'PU4');
  try {
    const tc = (await pairTokens(pu4, q.Q1)).confirm ?? '';
    const tc2 = (await pairTokens(pu4, q.Q2)).confirm ?? '';
    // (a) The update of the entry fails in the database.
    await dup.take('entry-update');
    try {
      const res = await act(pu4, q.Q1, { action: 'confirm', token: tc, reason: R1 });
      expect(res.status()).toBe(500);
      const text = await res.text();
      expect(text).toContain('The action cannot be done now');
      expect(text).toContain('The action cannot be done now. Try again later.');
      expect(text).toContain('Request ID: ');
      for (const detail of [...TECHNICAL, 'duplicate_entry', 'permission denied']) {
        expect(text.includes(detail), detail).toBe(false);
      }
    } finally {
      await dup.give('entry-update');
    }
    expect((await dup.entryRow(q.Q1))?.status).toBe('open');
    expect(await eventsOf(world, 'duplicate.decide', q.Q1)).toEqual([]);

    // (b) The right is back.
    const again = await act(pu4, q.Q1, { action: 'confirm', token: tc, reason: R1 });
    expect(location(again)).toBe(`/duplicates/${q.Q1}?notice=confirmed`);

    // (c) M is not there.
    await control.mStop();
    try {
      const list = await pu4.get('/duplicates', NO_REDIRECT);
      expect(list.status()).toBe(503);
      const listText = await list.text();
      expect(
        listText.includes('The console is not available now. Try again later.') ||
          listText.includes('The duplicate queue cannot be shown now. Try again later.'),
      ).toBe(true);
      const post = await act(pu4, q.Q2, { action: 'confirm', token: tc2, reason: R1 });
      expect(post.status()).toBe(503);
      const postText = await post.text();
      expect(postText).toContain('The action cannot be done now. Try again later.');
      for (const text of [listText, postText]) {
        expect(text).not.toContain('ECONNREFUSED');
        expect(text).not.toContain('127.0.0.1:');
      }
    } finally {
      await control.mStart();
    }
    expect((await dup.entryRow(q.Q2))?.status).toBe('open');
  } finally {
    await pu4.dispose();
  }
});

test('TC-R1-26-49 a reason with HTML and SQL text is stored and shown as text', async ({
  world,
  playwright,
}) => {
  test.setTimeout(90_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { q } = await dup.fq();
  const reason = "<img src=x onerror=alert(1)> x'); DROP TABLE candidate_link;--";
  const pu4 = await session(world, playwright, 'PU4');
  try {
    const tc = (await pairTokens(pu4, q.Q1)).confirm ?? '';
    const res = await act(pu4, q.Q1, { action: 'confirm', token: tc, reason });
    expect(location(res)).toBe(`/duplicates/${q.Q1}?notice=confirmed`);
    const table = await world.central((client) =>
      client.query<{ name: string | null }>(
        "select to_regclass('public.candidate_link')::text as name",
      ),
    );
    expect(table.rows[0]?.name).toBe('candidate_link');
    expect((await dup.entryRow(q.Q1))?.decision_reason).toBe(reason);
    expect((await dup.linkRow(q.Q1))?.link_reason).toBe(reason);
    const html = await (await pu4.get(`/duplicates/${q.Q1}`, NO_REDIRECT)).text();
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
  } finally {
    await pu4.dispose();
  }
});

test('TC-R1-26-36 no log line of M or of the console has a candidate value', async ({
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  const dup = duplicateWorld(world, playwright);
  await dup.reset();
  const { a } = await dup.fq();
  const named = {
    C8: await dup.named('C8'),
    C9: await dup.named('C9'),
    C12: await dup.named('C12'),
    C13: await dup.named('C13'),
  };
  const e89 = await dup.entry(named.C8, named.C9);
  const e1213 = await dup.entry(named.C12, named.C13);
  const pu4 = await session(world, playwright, 'PU4');
  const pa1 = await session(world, playwright, 'PA1');
  const secrets: string[] = [await cookieOf(pu4), await cookieOf(pa1)];
  try {
    const list = await pu4.get('/duplicates?drive=kpsi26&age=7', NO_REDIRECT);
    expect(list.status()).toBe(200);
    const t89 = await pairTokens(pu4, e89);
    const t1213 = await pairTokens(pu4, e1213);
    secrets.push(...Object.values(t89), ...Object.values(t1213));
    const confirmed = await act(pu4, e89, {
      action: 'confirm',
      token: t89.confirm ?? '',
      reason: RB,
    });
    expect(location(confirmed)).toBe(`/duplicates/${e89}?notice=confirmed`);
    const refused = await act(pu4, e1213, {
      action: 'refuse',
      token: t1213.refuse ?? '',
      reason: R1,
    });
    expect(location(refused)).toBe(`/duplicates/${e1213}?notice=refused`);
    const tu = await pairTokens(pa1, e89);
    secrets.push(...Object.values(tu));
    const unlinked = await act(pa1, e89, { action: 'unlink', token: tu.unlink ?? '', ...UL1 });
    expect(location(unlinked)).toBe(`/duplicates/${e89}?notice=unlinked`);
  } finally {
    await pu4.dispose();
    await pa1.dispose();
  }

  const values: string[] = [R1, U1, RB, '@example.test', 'MITA MONDAL', ...secrets];
  const accounts = await world.central(
    async (c) =>
      (
        await c.query<{ id: string; name: string; dob: string; mobile: string; reg: string }>(
          "select id::text as id, name, to_char(date_of_birth, 'YYYY-MM-DD') as dob, mobile, registration_no as reg from public.candidate_account",
        )
      ).rows,
  );
  expect(accounts.length).toBe(a.length + 4);
  for (const account of accounts) {
    values.push(account.name, account.dob, account.mobile, account.reg);
  }
  const parents = await world.central(
    async (c) =>
      (
        await c.query<{ father: string | null; mother: string | null }>(
          'select father_name as father, mother_name as mother from public.candidate_profile',
        )
      ).rows,
  );
  for (const parent of parents) {
    for (const value of [parent.father, parent.mother]) if (value) values.push(value);
  }

  const mLines = await world.mLog();
  const consoleLines = await world.consoleLog();
  expect(mLines.length).toBeGreaterThan(0);
  const texts = [...mLines.map((line) => JSON.stringify(line)), ...consoleLines];
  for (const text of texts) {
    for (const value of values) expectNotInText(text, value);
  }

  // The event lines of R1-08 and R1-50: only their fields and the standard fields of the logger.
  const STANDARD = new Set(['level', 'time', 'msg', 'group']);
  const fieldsOf = (line: Row): string[] =>
    Object.keys(line)
      .filter((key) => !STANDARD.has(key))
      .sort();
  const decided = mLines.filter((line) => line.event === 'duplicate_decided');
  const unlinkedLines = mLines.filter((line) => line.event === 'duplicate_unlinked');
  // The lines of the test steps, and the lines of the Given (fq).
  expect(decided.filter((line) => [e89, e1213].includes(line.entryId as string))).toHaveLength(2);
  expect(unlinkedLines.filter((line) => line.entryId === e89)).toHaveLength(1);
  for (const line of decided) {
    expect(fieldsOf(line)).toEqual(['actorId', 'decision', 'entryId', 'event', 'requestId']);
  }
  for (const line of unlinkedLines) {
    expect(fieldsOf(line)).toEqual(['actorId', 'entryId', 'event', 'reasonCode', 'requestId']);
  }

  // Each URL of a duplicate request has only an entry ID and filter values.
  const URL_FORM =
    /^\/admin\/v1\/duplicates(\/[0-9a-f-]{36}(\/(decision|unlink))?)?(\?((status|drive|olderThanDays|limit|cursor)=[A-Za-z0-9_.%-]*&?)*)?$/;
  for (const line of await world.mRequests()) {
    if (line.path.startsWith(DUPLICATES)) expect(line.path).toMatch(URL_FORM);
  }
});
