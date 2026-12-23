// The new staff account in the browser (R1-106 Task 6, TC-R1-106-29, -30): the first password shows
// 1 time and stays in the page only (no URL, cookie, storage, log or console line), and a lost
// answer never makes a second account. No assertion message has a first password.
import { formatIst } from '../../lib/audit-view';
import { expect, test } from './fixtures';
import { tableOf } from './pages';
import { E2E_ORIGIN, UA } from './ports';
import {
  NEW,
  REASON,
  STAFF_API,
  control,
  countOf,
  createdBy,
  expectAuditRow,
  fillNew,
  hasSecret,
  logLines,
  openPage,
  recordUrls,
  showsText,
  staffPage,
  submitNew,
  timesShown,
  type NewAccount,
} from './staff-pages';
import { SESSION, type Row, type World } from './world';

const SECRET_REASON = 'REASON-SECRET-77';
const NEW_ONE: NewAccount = {
  name: 'সৌরভ পাল',
  email: 'new.one@prb.example.test',
  role: 'prb_user',
  reason: SECRET_REASON,
};

// The accounts with the e-mail address of the new account.
function rowsOfEmail(world: World): Promise<Row[]> {
  return world.central(async (client) => {
    const result = await client.query<Row>(
      'select id::text as id, name, role, status, password_must_change from public.staff_account where lower(email) = $1',
      [NEW_ONE.email],
    );
    return result.rows;
  });
}

// The audit rows staff.create of the new account.
async function createEvents(world: World): Promise<Row[]> {
  const rows = await world.auditEvents('staff.create');
  return rows.filter((row) => (row.new_value as { email?: string }).email === NEW_ONE.email);
}

test('TC-R1-106-29 the first password shows 1 time and stays in the page only', async ({
  browser,
  world,
  playwright,
}) => {
  test.setTimeout(120_000);
  await world.seed('SA1');
  const page = await staffPage(browser, world, 'SA1');
  const context = page.context();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: E2E_ORIGIN });

  // The records. `bodies` has the body of each request that is not the create.
  const urls = recordUrls(page);
  const referers: Promise<string>[] = [];
  const bodies: string[] = [];
  const creates: string[] = [];
  const lines: string[] = [];
  const state: string[] = [];
  page.on('request', (request) => {
    const referer = request.headers().referer ?? '';
    referers.push(
      request.allHeaders().then(
        (headers) => headers.referer ?? '',
        () => referer, // a request that the browser stopped
      ),
    );
    if (request.method() === 'POST' && request.url().endsWith(STAFF_API)) {
      creates.push(new URL(request.url()).pathname);
    } else {
      bodies.push(request.postData() ?? '');
    }
  });
  page.on('console', (message) => lines.push(message.text()));
  page.on('pageerror', (error) => lines.push(error.message));
  // The title, the cookies and the 2 storages of the page as it is now.
  const recordState = async (): Promise<void> => {
    state.push(await page.title());
    state.push(JSON.stringify(await context.cookies()));
    state.push(
      await page.evaluate(() =>
        JSON.stringify([window.localStorage, window.sessionStorage, history.state]),
      ),
    );
  };
  const status = page.getByRole('main').getByRole('status');

  try {
    await openPage(page, '/staff/new');
    await fillNew(page, NEW_ONE);
    const button = page.getByRole('button', { name: NEW.submit, exact: true });
    const first = await createdBy(page, () => button.dblclick());
    const fp = first.initialPassword;
    expect(fp.length).toBe(20);

    await test.step('the created screen shows the password 1 time', async () => {
      expect(await timesShown(page, fp)).toBe(1);
      await showsText(page, NEW.warning);
      await showsText(page, 'in a safe way');
      await showsText(
        page,
        `The first password ends at ${formatIst(first.firstPasswordExpiresAt)}.`,
      );
      expect(creates).toEqual([STAFF_API]);
      await recordState();
    });

    await test.step('the copy button, and a clipboard that refuses', async () => {
      const copy = page.getByRole('button', { name: NEW.copy, exact: true });
      await copy.click();
      await countOf(status.filter({ hasText: NEW.copied }), 1);
      const copied = await page.evaluate(
        async (value) => (await navigator.clipboard.readText()) === value,
        fp,
      );
      expect(copied).toBe(true);
      await page.evaluate(() => {
        Object.defineProperty(navigator.clipboard, 'writeText', {
          value: () => Promise.reject(new Error('refused')),
        });
      });
      await copy.click();
      await countOf(status.filter({ hasText: NEW.copyFailed }), 1);
      const selected = await page.locator('main code').evaluate((element, value) => {
        const selection = window.getSelection();
        selection?.selectAllChildren(element);
        return selection?.toString().trim() === value;
      }, fp);
      expect(selected).toBe(true);
      await recordState();
    });

    await test.step('a reload does not show the password again', async () => {
      await page.reload();
      await control(page, 'name').waitFor();
      expect((await page.content()).includes(fp)).toBe(false);
    });

    const others: string[] = [];
    await test.step('another account, a link, then back: no password', async () => {
      await fillNew(page, { ...NEW_ONE, email: 'new.two@prb.example.test', reason: REASON });
      const second = await createdBy(page, () => submitNew(page));
      others.push(second.initialPassword);
      await page.getByRole('button', { name: NEW.another, exact: true }).click();
      expect(await control(page, 'name').inputValue()).toBe('');
      expect((await page.content()).includes(second.initialPassword)).toBe(false);

      await fillNew(page, { ...NEW_ONE, email: 'new.three@prb.example.test', reason: REASON });
      const third = await createdBy(page, () => submitNew(page));
      others.push(third.initialPassword);
      await page.getByRole('link', { name: NEW.toList, exact: true }).click();
      await page.waitForURL('/staff');
      await tableOf(page, 'Staff accounts').waitFor();
      expect((await page.content()).includes(third.initialPassword)).toBe(false);
      await page.goBack();
      await page.waitForURL('/staff/new');
      await control(page, 'name').waitFor();
      expect((await page.content()).includes(third.initialPassword)).toBe(false);
      await recordState();
    });

    await test.step('a page that the browser keeps for "back" has no password', async () => {
      // Playwright switches the back-forward cache off, so the test sends its events.
      await fillNew(page, { ...NEW_ONE, email: 'new.four@prb.example.test', reason: REASON });
      const fourth = await createdBy(page, () => submitNew(page));
      others.push(fourth.initialPassword);
      const kept = await page.evaluate((value) => {
        const shows = (): boolean => document.documentElement.outerHTML.includes(value);
        const before = shows();
        window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
        return [before, shows()];
      }, fourth.initialPassword);
      expect(kept).toEqual([true, false]);
      const loaded = page.waitForEvent('load');
      await page.evaluate(() => {
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      });
      await loaded;
      await control(page, 'name').waitFor();
      expect((await page.content()).includes(fourth.initialPassword)).toBe(false);
    });

    await test.step('the password and the reason are in no record', async () => {
      expect(creates).toEqual([STAFF_API, STAFF_API, STAFF_API, STAFF_API]);
      // 1 request for each create at the admin group too (the log line comes after the answer).
      await expect
        .poll(async () =>
          (await world.mRequests()).filter(
            (request) => request.method === 'POST' && request.path === STAFF_API,
          ),
        )
        .toHaveLength(4);
      const records: Record<string, readonly string[]> = {
        urls,
        referers: await Promise.all(referers),
        bodies,
        console: lines,
        state,
        logs: await logLines(world),
      };
      expect(records.logs?.length).toBeGreaterThan(0);
      for (const [name, texts] of Object.entries(records)) {
        for (const secret of [fp, ...others, SECRET_REASON]) {
          expect(hasSecret(texts, secret), name).toBe(false);
        }
      }
    });

    await test.step('1 account, 1 audit row, and the password is correct', async () => {
      expect(await rowsOfEmail(world)).toEqual([
        {
          id: first.id,
          name: NEW_ONE.name,
          role: 'prb_user',
          status: 'active',
          password_must_change: true,
        },
      ]);
      const events = await createEvents(world);
      expect(events).toHaveLength(1);
      const [event = {}] = events;
      expect(JSON.stringify(event).includes(fp)).toBe(false);
      expectAuditRow(event, world, first.id, SECRET_REASON);
      expect(event.new_value).toEqual({
        email: NEW_ONE.email,
        name: NEW_ONE.name,
        role: 'prb_user',
      });
      const request = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
      try {
        const step = await request.post(SESSION, {
          headers: { origin: E2E_ORIGIN },
          data: { email: NEW_ONE.email, password: fp },
        });
        expect(step.status()).toBe(200);
      } finally {
        await request.dispose();
      }
    });
  } finally {
    await context.close();
  }
});

test('TC-R1-106-27 (page) a refused create shows its text, and an ended session opens the sign-in', async ({
  browser,
  world,
}) => {
  await world.seed('SA1');
  const page = await staffPage(browser, world, 'SA1');
  let status = 0;
  try {
    await page.route(`**${STAFF_API}`, (route) =>
      route.fulfill({ status, contentType: 'application/json', body: '{"error":"zz_zz"}' }),
    );
    await openPage(page, '/staff/new');
    await fillNew(page, { ...NEW_ONE, reason: REASON });
    const summary = page.locator('.rb-errsum');
    for (const [code, text] of [
      [400, 'Check the name and the e-mail address.'],
      [403, 'You do not have access to this page'],
    ] as const) {
      status = code;
      await submitNew(page);
      await expect(summary).toContainText(text);
      await expect(page.locator('main')).not.toContainText('zz_zz');
    }
    status = 401;
    await submitNew(page);
    // /sign-in/ended sends the person to the sign-in page, with a notice.
    await page.waitForURL('/sign-in?returnTo=%2Fstaff%2Fnew&notice=session-ended');
    expect(await rowsOfEmail(world)).toHaveLength(0);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-106-30 after a lost answer the page says that the account may exist', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  await world.seed('SA1');
  const page = await staffPage(browser, world, 'SA1');
  try {
    // The admin group makes the account, then the browser loses the answer.
    const lost: string[] = [];
    await page.route(`**${STAFF_API}`, async (route) => {
      const answer = await route.fetch();
      lost.push(((await answer.json()) as { initialPassword: string }).initialPassword);
      await route.abort();
    });
    await openPage(page, '/staff/new');
    await fillNew(page, { ...NEW_ONE, reason: REASON });
    await submitNew(page);
    await showsText(page, 'The account may exist');
    await showsText(page, 'The answer did not arrive. Look in the list before you try again.');
    expect(lost.length).toBe(1);
    expect((await page.content()).includes(lost[0] ?? '')).toBe(false);
    await page.unroute(`**${STAFF_API}`);

    await page.getByRole('link', { name: NEW.toList, exact: true }).click();
    await expect(page).toHaveURL('/staff');
    await expect(
      tableOf(page, 'Staff accounts').locator('tbody tr').filter({ hasText: NEW_ONE.email }),
    ).toHaveCount(1);

    // The same data again: the error of the e-mail field.
    await openPage(page, '/staff/new');
    await fillNew(page, { ...NEW_ONE, reason: REASON });
    await submitNew(page);
    const summary = page.locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(summary).toContainText(
      'An active account has this e-mail address. Its first password cannot show again.',
    );
    await expect(control(page, 'email')).toHaveAttribute('aria-invalid', 'true');
    expect(await rowsOfEmail(world)).toHaveLength(1);
    expect(await createEvents(world)).toHaveLength(1);
  } finally {
    await page.context().close();
  }
});
