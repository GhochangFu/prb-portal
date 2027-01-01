// The action controls of the drive configuration in the console (R1-29 Task 16): prepare, approve,
// refuse, publish and the re-check decision of a PRB admin, the errors of the actions and the
// double submit, in Chromium. The world is `G1` of the test-case file (world.drivesWorld()).
// TC-R1-29-75 and TC-R1-29-77 also run with no JavaScript: each form is a plain form POST.
import type { Browser, Locator, Page } from '@playwright/test';
import { formTokenOf } from '../../lib/form-token.server';
import { DRIVE_TEXT, TEXT } from '../../lib/messages';
import { expectNoAxeViolations } from '../helpers';
import { expect, test } from './fixtures';
import { tableOf, tableTexts } from './pages';
import { E2E_ORIGIN, TAP_PORT, UA } from './ports';
import { SESSION, STAFF_COOKIE, type SeedName, type World } from './world';

// Each flow signs in 2 or 3 persons and runs axe after each step: on a slow runner that takes
// more than the default 30 s.
test.describe.configure({ timeout: 90_000 });

const CODE = 'kp_cons_2024';
const NAME_EN = 'KP Constable / Lady Constable 2024';
const PAGE = `/drives/${CODE}/versions/2`;
const ACT = `${PAGE}/act`;
const FLOW_URL = /^\/drives\/kp_cons_2024\/versions\/2(\?notice=[a-z_]+)?$/;
const NO_ACCESS = 'You do not have access to this page';
const BN_REASON = 'ফি-এর অঙ্ক বিজ্ঞাপনের সঙ্গে মেলে না';
const EN_REASON = 'The fee row does not match the order';
// The texts that no error body can have (design §16).
const DETAILS = [
  'at ',
  'select',
  'ECONNREFUSED',
  `127.0.0.1:${String(TAP_PORT)}`,
  '127.0.0.1',
  'internal_error',
];
const STACK_LINE = /\n\s+at /;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
// The port of the forwarder to M alone, as a number: the random request ID of the body is removed
// first, because its hex digits can contain the 4 digits of the port.
const PORT_ALONE = new RegExp(`(?<![0-9A-Za-z])${String(TAP_PORT)}(?![0-9A-Za-z])`);

// The body has no technical detail: no text of DETAILS, no stack line and not the port of M.
function expectNoDetail(body: string): void {
  for (const text of DETAILS) expect(body.includes(text), text).toBe(false);
  expect(body).not.toMatch(STACK_LINE);
  expect(body.replace(UUID, ''), 'the port of M').not.toMatch(PORT_ALONE);
}

// A new page in a new browser context with the account signed in (the 2 POST calls of R1-07).
async function signedIn(
  browser: Browser,
  world: World,
  name: SeedName,
  javaScriptEnabled = true,
): Promise<Page> {
  const context = await browser.newContext({
    baseURL: E2E_ORIGIN,
    userAgent: UA,
    javaScriptEnabled,
  });
  const page = await context.newPage();
  await world.logIn(page, name);
  return page;
}

// axe runs in the page: only with JavaScript. With javaScriptEnabled false, AxeBuilder.analyze()
// stops with "Frame cannot run scripts" (tried in R1-29 Task 17).
async function axe(page: Page, javaScriptEnabled: boolean): Promise<void> {
  if (javaScriptEnabled) await expectNoAxeViolations(page);
}

function pathOf(page: Page): string {
  const url = new URL(page.url());
  return url.pathname + url.search;
}

// The value of the row of the version details with the label.
function detail(page: Page, label: string): Locator {
  return page
    .locator('main dl > div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator('dd');
}

// A button or a link of the main part with the exact name.
function control(page: Page, name: string): Locator {
  const main = page.getByRole('main');
  // The list of the parts has a link with the same name as its card (R1-161).
  return main
    .getByRole('button', { name, exact: true })
    .or(
      main.locator('a:not(.rb-console-parts a)').and(page.getByRole('link', { name, exact: true })),
    );
}

// Selects the control and waits for the page of the notice.
async function select(page: Page, name: string, notice: string): Promise<void> {
  await control(page, name).click();
  await page.waitForURL((url) => url.searchParams.get('notice') === notice);
}

// The state of each version of the drive page.
async function versionStates(page: Page): Promise<Record<string, string>> {
  await page.goto(`/drives/${CODE}`);
  const { rows } = await tableTexts(tableOf(page, 'Versions'));
  return Object.fromEntries(rows.map((row) => [row[0] ?? '', row[1] ?? '']));
}

async function prepareAndApprove(
  browser: Browser,
  world: World,
  javaScriptEnabled: boolean,
): Promise<void> {
  await world.drivesWorld();
  const sa1 = await signedIn(browser, world, 'SA1', javaScriptEnabled);
  await sa1.goto(PAGE);
  expect(pathOf(sa1)).toMatch(FLOW_URL);
  await axe(sa1, javaScriptEnabled);
  await select(sa1, 'Prepare for publish', 'prepared');
  for (let load = 0; load < 2; load += 1) {
    expect(pathOf(sa1)).toMatch(FLOW_URL);
    await expect(detail(sa1, 'State')).toHaveText('Prepared');
    await expect(sa1.getByText(TEXT.ownVersion, { exact: true })).toHaveCount(1);
    await expect(control(sa1, 'Approve')).toHaveCount(0);
    await expect(control(sa1, 'Refuse')).toHaveCount(0);
    await axe(sa1, javaScriptEnabled);
    if (load === 0) await sa1.reload();
  }
  await sa1.context().close();

  const hash = (await world.publishRow(CODE, 2))?.content_hash;
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  const sa2 = await signedIn(browser, world, 'SA2', javaScriptEnabled);
  await sa2.goto(PAGE);
  expect(pathOf(sa2)).toMatch(FLOW_URL);
  await expect(control(sa2, 'Approve')).toBeVisible();
  await expect(control(sa2, 'Refuse')).toBeVisible();
  await expect(sa2.getByRole('main').getByText(String(hash)).first()).toBeVisible();
  await axe(sa2, javaScriptEnabled);
  await select(sa2, 'Approve', 'approved');
  expect(pathOf(sa2)).toMatch(FLOW_URL);
  await expect(detail(sa2, 'State')).toHaveText('Approved');
  await expect(control(sa2, 'Publish')).toBeVisible();
  await axe(sa2, javaScriptEnabled);
  await sa2.context().close();
}

async function publishAndRecheck(
  browser: Browser,
  world: World,
  javaScriptEnabled: boolean,
): Promise<void> {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  await world.driveApprove(CODE, 2, 'SA2');

  const sa1 = await signedIn(browser, world, 'SA1', javaScriptEnabled);
  await sa1.goto(PAGE);
  await control(sa1, 'Publish').click();
  await sa1.waitForURL(`${E2E_ORIGIN}${PAGE}/publish`);
  await expect(sa1.getByRole('heading', { level: 1 })).toHaveText(
    `Publish version 2 of ${NAME_EN}?`,
  );
  await axe(sa1, javaScriptEnabled);
  await select(sa1, 'Publish', 'awaiting_recheck');
  await expect(detail(sa1, 'State')).toHaveText('Waiting for re-check approval');
  await axe(sa1, javaScriptEnabled);
  await control(sa1, 'Re-check of the applications').click();
  await sa1.waitForURL(`${E2E_ORIGIN}${PAGE}/recheck`);
  await expect(control(sa1, 'Approve the re-check')).toHaveCount(0);
  await axe(sa1, javaScriptEnabled);
  await sa1.context().close();

  const pa1 = await signedIn(browser, world, 'PA1', javaScriptEnabled);
  const answer = await pa1.goto(`${PAGE}/recheck`);
  expect(answer?.status()).toBe(200);
  await expect(pa1.getByRole('heading', { level: 1 })).toHaveText(
    'Re-check of the applications for version 2',
  );
  const section = (heading: string) =>
    pa1.locator('main section').filter({
      has: pa1.getByRole('heading', { level: 2, name: heading, exact: true }),
    });
  await expect(section('Applications that are not eligible now (0)')).toContainText('None');
  const fees = section('Fee differences (4)').locator('table');
  const { rows } = await tableTexts(fees);
  expect(rows.map((row) => [row[0], row[3], row[4], row[5]])).toEqual([
    ['A-0001', '₹170', '₹180', '₹10 higher'],
    ['A-0003', '₹170', '₹180', '₹10 higher'],
    ['A-0004', '₹170', '₹180', '₹10 higher'],
    ['A-0005', '₹193', '₹203', '₹10 higher'],
  ]);
  await axe(pa1, javaScriptEnabled);
  await select(pa1, 'Approve the re-check', 'recheck_approved');
  expect(pathOf(pa1)).toMatch(FLOW_URL);
  await expect(detail(pa1, 'State')).toHaveText('Published');
  await axe(pa1, javaScriptEnabled);
  const states = await versionStates(pa1);
  expect(states['View version 2']).toBe('Published');
  expect(states['View version 1']).toBe('Replaced');
  await axe(pa1, javaScriptEnabled);
  await pa1.context().close();
}

test('TC-R1-29-74 the console shows no publish control to a PRB admin, and M refuses a forged POST', async ({
  browser,
  world,
}) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const page = await signedIn(browser, world, 'PA1');
  const answer = await page.goto(PAGE);
  expect(answer?.status()).toBe(200);
  await expect(detail(page, 'State')).toHaveText('Prepared');
  for (const name of ['Approve', 'Refuse', 'Prepare for publish', 'Publish']) {
    await expect(control(page, name), name).toHaveCount(0);
  }

  // drivesWorld() approves version 1 of 3 drives: the count of this test starts after it.
  const approved = await world.auditCount('drive_config.approved');
  const cookie = (await page.context().cookies()).find((c) => c.name === STAFF_COOKIE)?.value;
  expect(cookie).toBeDefined();
  const hash = String((await world.publishRow(CODE, 2))?.content_hash);
  const forged = await page.request.post(ACT, {
    headers: { origin: E2E_ORIGIN },
    form: {
      action: 'approve',
      token: formTokenOf(String(cookie), CODE, '2', 'approve'),
      contentHash: hash,
    },
    maxRedirects: 0,
  });
  expect(forged.status()).toBe(403);
  expect(await forged.text()).toContain(NO_ACCESS);
  // The form token of the console is valid, so the 403 is the answer of M (the console makes no
  // call when its own check fails): M got exactly 1 approve call and refused it.
  const approveCalls = async () =>
    (await world.mRequests()).filter(
      (req) => req.method === 'POST' && req.path === `/admin/v1/drives/${CODE}/versions/2/approve`,
    );
  await expect
    .poll(approveCalls)
    .toEqual([
      { method: 'POST', path: `/admin/v1/drives/${CODE}/versions/2/approve`, status: 403 },
    ]);
  expect((await world.publishRow(CODE, 2))?.state).toBe('prepared');
  expect(await world.auditCount('drive_config.approved')).toBe(approved);
  await page.context().close();
});

test('TC-R1-29-75 2 persons prepare and approve', async ({ browser, world }) => {
  await prepareAndApprove(browser, world, true);
});

test('TC-R1-29-76 a refusal needs a reason (Review Focus line 4)', async ({ browser, world }) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const page = await signedIn(browser, world, 'SA2');
  await page.goto(PAGE);
  const field = page.getByLabel('Reason for the refusal');
  const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });

  await control(page, 'Refuse').click();
  await expect(summary).toBeVisible();
  await expect(summary).toBeFocused();
  const link = summary.getByRole('link', { name: TEXT.reasonRequired, exact: true });
  const id = await field.getAttribute('id');
  await expect(link).toHaveAttribute('href', `#${String(id)}`);
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  const describedBy = (await field.getAttribute('aria-describedby')) ?? '';
  const errorIds = describedBy.split(' ').filter((one) => one !== '');
  expect(errorIds.length).toBeGreaterThan(0);
  const errorTexts = await Promise.all(
    errorIds.map((one) => page.locator(`[id="${one}"]`).innerText()),
  );
  expect(errorTexts.join(' ')).toContain(TEXT.reasonRequired);
  await expect(page).toHaveTitle(/^Error: /);
  await expectNoAxeViolations(page);

  const long = 'ক'.repeat(1001);
  await field.fill(long);
  await control(page, 'Refuse').click();
  await expect(summary).toContainText(TEXT.reasonTooLong);
  await expect(summary).toBeFocused();
  await expect(field).toHaveValue(long);
  expect(pathOf(page)).toBe(PAGE);

  await field.fill(BN_REASON);
  await select(page, 'Refuse', 'refused');
  await expect(detail(page, 'State')).toHaveText('Refused');
  const reason = detail(page, 'Reason for the refusal').locator('[lang="bn"]');
  await expect(reason).toHaveText(BN_REASON);
  expect(await reason.textContent()).toBe(BN_REASON);
  expect((await world.publishRow(CODE, 2))?.refusal_reason).toBe(BN_REASON);
  await expectNoAxeViolations(page);
  await page.context().close();
});

// CI of 2026-12-14 (R1-28 PR): on a slow runner React writes the metadata title into the text node
// of <title> after the form has set "Error: ", so TC-R1-29-76 saw the plain title. This writes the
// plain title the same way: the form puts the prefix back while its errors show.
test('R1-28 CI: the title keeps "Error: " when the page writes its title again', async ({
  browser,
  world,
}) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const page = await signedIn(browser, world, 'SA2');
  await page.goto(PAGE);
  const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
  await control(page, 'Refuse').click();
  await expect(summary).toBeVisible();
  await expect(page).toHaveTitle(/^Error: /);
  const plain = (await page.title()).slice('Error: '.length);
  await page.evaluate((text) => {
    const node = document.querySelector('title')?.firstChild;
    if (node instanceof Text) node.data = text;
  }, plain);
  await expect(page).toHaveTitle(`Error: ${plain}`);
  await page.context().close();
});

test('TC-R1-29-77 publish and the re-check approval', async ({ browser, world }) => {
  await publishAndRecheck(browser, world, true);
});

test('TC-R1-29-79 (a) errors show no technical detail: a version that changed', async ({
  browser,
  world,
}) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const sa2 = await signedIn(browser, world, 'SA2');
  const sa3 = await signedIn(browser, world, 'SA3');
  await sa2.goto(PAGE);
  await sa3.goto(PAGE);
  const approved = await world.auditCount('drive_config.approved');
  await select(sa2, 'Approve', 'approved');
  await select(sa3, 'Approve', 'changed');
  await expect(detail(sa3, 'State')).toHaveText('Approved');
  await expect(sa3.getByRole('status').filter({ hasText: TEXT.versionChanged })).toBeVisible();
  expect(await world.auditCount('drive_config.approved')).toBe(approved + 1);
  await sa2.context().close();
  await sa3.context().close();
});

test('TC-R1-29-79 (b) errors show no technical detail: an error of the database', async ({
  browser,
  world,
}) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const page = await signedIn(browser, world, 'SA2');
  await page.goto(PAGE);
  await world.breakApprove(true);
  try {
    const [response] = await Promise.all([
      page.waitForResponse((res) => new URL(res.url()).pathname === ACT),
      control(page, 'Approve').click(),
    ]);
    expect(response.status()).toBe(500);
    const body = await response.text();
    expect(body).toContain(TEXT.actionFailed);
    expectNoDetail(body);
    await expect(page.locator('body')).toContainText(TEXT.actionFailed);
  } finally {
    await world.breakApprove(false);
  }
  expect((await world.publishRow(CODE, 2))?.state).toBe('prepared');
  await page.context().close();
});

test('TC-R1-29-79 (c) errors show no technical detail: M does not answer', async ({
  browser,
  world,
  control: services,
}) => {
  await world.drivesWorld();
  const page = await signedIn(browser, world, 'SA2');
  await services.mStop();
  const answer = await page.goto(`/drives/${CODE}`);
  expect(answer?.status()).toBe(503);
  const body = (await answer?.text()) ?? '';
  expect(body).toContain(TEXT.unavailable);
  expectNoDetail(body);
  await page.context().close();
});

test('TC-R1-29-83 a double click publishes 1 time', async ({ browser, world }) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  await world.driveApprove(CODE, 2, 'SA2');
  const page = await signedIn(browser, world, 'SA1');
  await page.goto(`${PAGE}/publish`);

  const published = await world.auditCount('drive_config.published');
  const posts: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === ACT) {
      posts.push(request.url());
    }
  });
  // The answer comes 300 ms later. The page logs each change of aria-disabled of the button: a
  // locator cannot read the old page while the navigation runs.
  const marks: string[] = [];
  page.on('console', (message) => {
    if (message.text().startsWith('aria-disabled=')) marks.push(message.text());
  });
  await page.evaluate(() => {
    const button = document.querySelector('main form button[type="submit"]');
    if (button === null) throw new Error('no submit button');
    new MutationObserver(() => {
      console.log(`aria-disabled=${String(button.getAttribute('aria-disabled'))}`);
    }).observe(button, { attributes: true, attributeFilter: ['aria-disabled'] });
  });
  // The browser itself joins 2 submits that come before the first request starts, so a third
  // click comes while the first request waits for its answer.
  let requested: () => void = () => undefined;
  const firstRequest = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await page.route(`**${ACT}`, async (route) => {
    requested();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await route.continue();
  });
  const box = await control(page, 'Publish').boundingBox();
  if (box === null) throw new Error('no button "Publish"');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.dblclick(x, y);
  await firstRequest;
  await page.mouse.click(x, y);
  await page.waitForURL((url) => url.searchParams.get('notice') === 'awaiting_recheck');
  expect(marks).toEqual(['aria-disabled=true']);
  await expect(detail(page, 'State')).toHaveText('Waiting for re-check approval');
  expect(posts).toHaveLength(1);
  expect(await world.auditCount('drive_config.published')).toBe(published + 1);
  await page.context().close();
});

test('TC-R1-29-84 an ended session', async ({ browser, world }) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  const page = await signedIn(browser, world, 'SA2');
  // R1-52: the session warning reads the end of the session at the load. The session ends after
  // that read, so the click on "Approve" finds the ended session (not the warning).
  const read = page.waitForResponse(
    (res) => res.request().method() === 'GET' && new URL(res.url()).pathname === SESSION,
  );
  await page.goto(PAGE);
  expect((await read).status()).toBe(200);
  const approved = await world.auditCount('drive_config.approved');
  expect(await world.endSessions('sa2@prb.example.test')).toBeGreaterThan(0);
  await control(page, 'Approve').click();
  await page.waitForURL((url) => url.pathname === '/sign-in');
  const url = new URL(page.url());
  expect(url.search.startsWith('?returnTo=%2Fdrives%2Fkp_cons_2024%2Fversions%2F2')).toBe(true);
  expect(url.searchParams.get('returnTo')).toBe(PAGE);
  await expect(page.getByRole('main')).toContainText(TEXT.sessionEnded);
  expect((await world.publishRow(CODE, 2))?.state).toBe('prepared');
  expect(await world.auditCount('drive_config.approved')).toBe(approved);
  await page.context().close();
});

test('TC-R1-29-85 the PRB admin refuses the re-check', async ({ browser, world }) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  await world.driveApprove(CODE, 2, 'SA2');
  await world.drivePublish(CODE, 2, 'SA1');
  expect((await world.publishRow(CODE, 2))?.state).toBe('awaiting_recheck');

  const page = await signedIn(browser, world, 'PA1');
  await page.goto(`${PAGE}/recheck`);
  const summary = page.getByRole('alert').filter({ hasText: 'There is a problem' });
  await control(page, 'Refuse the re-check').click();
  await expect(summary).toBeFocused();
  await expect(summary.getByRole('link', { name: TEXT.reasonRequired, exact: true })).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByLabel('Reason for the refusal').fill(EN_REASON);
  await select(page, 'Refuse the re-check', 'recheck_refused');
  expect(pathOf(page)).toMatch(FLOW_URL);
  await expect(detail(page, 'State')).toHaveText('Re-check refused');
  await expect(detail(page, 'Reason for the refusal')).toHaveText(EN_REASON);
  await expectNoAxeViolations(page);
  const states = await versionStates(page);
  expect(states['View version 1']).toBe('Published');
  expect(states['View version 2']).toBe('Re-check refused');
  await expectNoAxeViolations(page);
  await page.context().close();
});

test('TC-R1-29-86 (console) a super admin publishes again after recheck_stale', async ({
  browser,
  world,
  control: ports,
}) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  await world.driveApprove(CODE, 2, 'SA2');
  await world.drivePublish(CODE, 2, 'SA1');
  expect((await world.publishRow(CODE, 2))?.state).toBe('awaiting_recheck');
  // An application after the list: the marker of the list is old.
  await ports.addApplication(CODE, 'A-0008');

  const pa1 = await signedIn(browser, world, 'PA1');
  await pa1.goto(`${PAGE}/recheck`);
  await select(pa1, 'Approve the re-check', 'recheck_stale');
  // R1-92: the notice is on the re-check page, which has the tick for the late applications.
  await expect(pa1.getByRole('main')).toContainText(TEXT.recheckStale);
  await expect(pa1.getByRole('main')).toContainText('State: Waiting for re-check approval');
  // A PRB admin has no config.publish: no link to publish again.
  await expect(control(pa1, TEXT.publishAgain)).toHaveCount(0);
  await expectNoAxeViolations(pa1);
  await pa1.context().close();

  const published = await world.auditCount('drive_config.published');
  const sa1 = await signedIn(browser, world, 'SA1');
  await sa1.goto(PAGE);
  await expect(control(sa1, 'Re-check of the applications')).toBeVisible();
  await expectNoAxeViolations(sa1);
  await control(sa1, TEXT.publishAgain).click();
  await sa1.waitForURL(`${E2E_ORIGIN}${PAGE}/publish`);
  await expect(sa1.getByRole('heading', { level: 1 })).toHaveText(
    `Publish version 2 of ${NAME_EN}?`,
  );
  await expect(sa1.getByRole('main')).toContainText(TEXT.publishAgainExplain);
  await expectNoAxeViolations(sa1);
  await select(sa1, TEXT.publishAgain, 'awaiting_recheck');
  await expect(detail(sa1, 'State')).toHaveText('Waiting for re-check approval');
  expect(await world.auditCount('drive_config.published')).toBe(published + 1);
  await expectNoAxeViolations(sa1);
  // The new list has the 7 applications of the port.
  await control(sa1, 'Re-check of the applications').click();
  await sa1.waitForURL(`${E2E_ORIGIN}${PAGE}/recheck`);
  await expect(sa1.getByRole('main')).toContainText('Applications checked: 7');
  await expectNoAxeViolations(sa1);
  await sa1.context().close();
});

test('TC-R1-92-64 the PRB admin approves the list with the application that came after it', async ({
  browser,
  world,
  control: ports,
}) => {
  await world.drivesWorld();
  await world.drivePrepare(CODE, 2, 'SA1');
  await world.driveApprove(CODE, 2, 'SA2');
  await world.drivePublish(CODE, 2, 'SA1');
  await ports.addApplication(CODE, 'A-0008');

  const page = await signedIn(browser, world, 'PA1');
  await page.goto(`${PAGE}/recheck`);
  const main = page.getByRole('main');
  await expect(main).toContainText('Submitted applications in the drive: 6');
  await expect(main).toContainText('Applications checked: 6');
  await expect(main).toContainText(
    'Changes under an older version after this list (submitted, edited or cancelled): 1',
  );
  const tick = page.getByRole('checkbox', { name: DRIVE_TEXT.includeLate });
  await expect(tick).not.toBeChecked();
  await expectNoAxeViolations(page);

  await select(page, 'Approve the re-check', 'recheck_stale');
  await expect(main).toContainText(TEXT.recheckStale);
  await expect(tick).not.toBeChecked();
  await expectNoAxeViolations(page);

  await tick.check();
  await select(page, 'Approve the re-check', 'recheck_approved');
  await expect(detail(page, 'State')).toHaveText('Published');
  await page.goto(`${PAGE}/recheck`);
  await expect(main).toContainText('Applications checked: 7');
  await expect(main).toContainText('they changed after the list: 1');
  await expect(tick).toHaveCount(0);
  await expectNoAxeViolations(page);
  await page.context().close();
});

test.describe('with no JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('TC-R1-29-75 (no JavaScript) 2 persons prepare and approve', async ({
    browser,
    world,
    javaScriptEnabled,
  }) => {
    await prepareAndApprove(browser, world, javaScriptEnabled);
  });

  test('TC-R1-29-77 (no JavaScript) publish and the re-check approval', async ({
    browser,
    world,
    javaScriptEnabled,
  }) => {
    await publishAndRecheck(browser, world, javaScriptEnabled);
  });

  // The notice takes the focus when the browser reads the page, not after the page script runs:
  // a slow device (or no JavaScript) still moves the focus to the result of the action.
  test('TC-R1-29-96 (no JavaScript) the notice of an action takes the focus', async ({
    browser,
    world,
  }) => {
    await world.drivesWorld();
    await world.drivePrepare(CODE, 2, 'SA1');
    const page = await signedIn(browser, world, 'SA2', false);
    await page.goto(PAGE);
    await page.getByLabel('Reason for the refusal').fill(BN_REASON);
    await select(page, 'Refuse', 'refused');
    const status = page.getByRole('status').filter({ hasText: TEXT.noticeRefused });
    await expect(status).toHaveCount(1);
    await expect(status).toBeFocused();
    await page.context().close();
  });
});
