// The change of a lost contact value in the browser (R1-105 Task 15, TC-R1-105-80, -81 and the
// console part of -63): a PRB admin finds the candidate, fills the form and opens a request. The
// services have no candidate group: the accounts are seeded (contact-world.ts).
import type { Page } from '@playwright/test';
import { expectNoAxeViolations } from '../helpers';
import {
  ACCOUNTS,
  contactWorld,
  E1,
  expectNoSecrets,
  field,
  N1,
  NO_ACCESS,
  press,
  PROOF,
  REASON,
  T0,
  urlsOf,
  valueOf,
} from './contact-world';
import { expect, test } from './fixtures';
import { signedIn, transitionsDone } from './helpdesk-pages';
import { navLinks } from './pages';

test.afterEach(async ({ world }) => {
  await contactWorld(world).reset();
});

// Also the first page after the sign-in, with no query: its last history entry can come late.
const FLOW_URL =
  /^http:\/\/[^/]+(\/dashboard|\/contact-changes(\/candidates\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})?)$/;
const SEND = 'Open the request';

async function fillForm(page: Page, mobile: string, reason = REASON): Promise<void> {
  await page.getByRole('radio', { name: 'Mobile number', exact: true }).check();
  await field(page, 'New mobile number').fill(mobile);
  await page.getByLabel('Proof that you checked').selectOption('madhyamik_admit');
  await field(page, 'Reference of the proof').fill(PROOF);
  await field(page, 'Reason').fill(reason);
}

test('TC-R1-105-80 a PRB admin finds the candidate and opens a request for the mobile number', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'PA1');
  try {
    const link = navLinks(page).filter({ hasText: 'Contact changes' });
    const urls = urlsOf(page);
    await expect(async () => {
      if (new URL(page.url()).pathname !== '/contact-changes') await link.click();
      await expect(page).toHaveURL(/\/contact-changes$/, { timeout: 1000 });
    }).toPass();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contact changes');
    await page.getByLabel('Search by').selectOption({ label: 'Mobile number' });
    await field(page, 'Search text').fill(ACCOUNTS.A1.mobile);
    await press(page, 'Search');
    await expect(page.getByRole('heading', { level: 2, name: 'Results' })).toBeFocused();
    await transitionsDone(page);
    await expectNoAxeViolations(page);
    await page.getByRole('link', { name: 'Change contact details of WBPRB26R0000001' }).click();

    await expect(page).toHaveURL(new RegExp(`/contact-changes/candidates/${ids.A1}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Change contact details');
    await expect(valueOf(page, 'Name')).toHaveText('ANANYA MONDAL');
    await expect(valueOf(page, 'Date of birth')).toHaveText('14 Aug 2003');
    await expect(valueOf(page, 'Registration number')).toHaveText('WBPRB26R0000001');
    await expect(valueOf(page, 'Present mobile number')).toHaveText('+91 98XXX XX001');
    await expect(page.locator('input[type=file]')).toHaveCount(0);
    await expect(page.getByText('Do not ask the candidate for a code.')).toBeVisible();

    // Both: the wait shows, and the 2 fields. Then back to the mobile number: 1 field.
    await page.getByRole('radio', { name: 'Both', exact: true }).check();
    await expect(page.getByText(/must wait 24 hours/)).toBeVisible();
    await expect(field(page, 'New e-mail address')).toBeVisible();
    await field(page, 'New e-mail address').fill(E1);
    await page.getByRole('radio', { name: 'Mobile number', exact: true }).check();
    await expect(field(page, 'New e-mail address')).toBeHidden();

    await fillForm(page, N1);
    await transitionsDone(page);
    await expectNoAxeViolations(page);
    // A double activation sends 1 request.
    await page.getByRole('button', { name: SEND, exact: true }).dblclick();
    const heading = page.getByRole('heading', { level: 2, name: 'The request is open' });
    await expect(heading).toBeFocused();
    await expect(valueOf(page, 'State')).toHaveText('Waiting');
    await expect(valueOf(page, 'The request ends at')).toHaveText('31 Dec 2026, 12:00 IST');
    await expect(page.getByRole('button', { name: SEND, exact: true })).toHaveCount(0);
    await transitionsDone(page);
    await expectNoAxeViolations(page);

    const rows = await contact.rows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ lost: 'mobile', new_mobile: N1, new_email: null });

    // TC-R1-105-63 (console): the pages have no other URL, and no secret is in a URL or a log.
    expect(urls.pages.length).toBeGreaterThan(1);
    for (const url of urls.pages) expect(url).toMatch(FLOW_URL);
    await expectNoSecrets(world, urls.requests);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-105-80 (access) a PRB user has no menu entry, no action and no form', async ({
  browser,
  world,
}) => {
  test.setTimeout(90_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  // PU1 can read A1 in the helpdesk: A1 has an application in kpsi26.
  await world.central(async (c) => {
    await c.query('set session_replication_role = replica');
    await c.query(
      "insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, current_stage, changed_at, version, deleted) values ('kpsi26', 1, $1, 'KS26000001', 'submitted', 'not_required', null, $2::timestamptz, 1, false)",
      [ids.A1, new Date(T0 - 86_400_000).toISOString()],
    );
  });
  const page = await signedIn(browser, world, 'PU1');
  try {
    await expect(navLinks(page)).toHaveText(['Helpdesk search']);
    const detail = await page.goto(`/helpdesk/candidates/${ids.A1}`);
    expect(detail?.status()).toBe(200);
    await expect(page.getByRole('link', { name: /contact/i })).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button')).toHaveCount(0);
    for (const path of ['/contact-changes', `/contact-changes/candidates/${ids.A1}`]) {
      const answer = await page.goto(path);
      expect(answer?.status(), path).toBe(403);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
      await expect(page.getByRole('main')).not.toContainText('ANANYA');
    }
  } finally {
    await page.context().close();
  }
});

test('TC-R1-105-81 the errors, the code step and a taken number keep the entries', async ({
  browser,
  world,
  control,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'PA1');
  try {
    const urls = urlsOf(page);
    await page.goto(`/contact-changes/candidates/${ids.A1}`);
    await control.clock(T0 + 301_000);

    // An empty reason.
    await fillForm(page, N1, '');
    await press(page, SEND);
    const summary = page.locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(page).toHaveTitle(/^Error: /);
    await summary.getByRole('link', { name: 'Enter the reason', exact: true }).click();
    await expect(field(page, 'Reason')).toBeFocused();
    expect(await contact.rows()).toHaveLength(0);

    // The code step: a wrong code is an error of the field, not an ended session.
    await field(page, 'Reason').fill(REASON);
    await press(page, SEND);
    const code = field(page, 'Code');
    await expect(code).toBeFocused();
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(code).toHaveAttribute('inputmode', 'numeric');
    await transitionsDone(page);
    await expectNoAxeViolations(page);
    const right = await world.code('PA1');
    const wrong = right.replace(/^./, (digit) => String((Number(digit) + 1) % 10));
    await code.fill(wrong);
    await press(page, 'Check the code');
    await expect(summary).toBeFocused();
    await expect(summary).toContainText('The code is not correct.');
    await expect(code).toHaveValue('');
    await code.fill(right);
    await press(page, 'Check the code');
    await expect(page.getByText('The code is correct. Open the request again.')).toBeVisible();
    await expect(code).toHaveCount(0);
    await expect(page.getByRole('radio', { name: 'Mobile number', exact: true })).toBeChecked();
    await expect(field(page, 'New mobile number')).toHaveValue(N1);
    await expect(page.getByLabel('Proof that you checked')).toHaveValue('madhyamik_admit');
    await expect(field(page, 'Reference of the proof')).toHaveValue(PROOF);
    await expect(field(page, 'Reason')).toHaveValue(REASON);

    // The number of A2: an error at the field, with nothing of A2.
    await field(page, 'New mobile number').fill(ACCOUNTS.A2.mobile);
    await press(page, SEND);
    await expect(summary).toBeFocused();
    await expect(field(page, 'New mobile number')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#contact-new-mobile-error')).toHaveText(
      'Another account has this mobile number. Enter a different number.',
    );
    const text = await page.content();
    for (const value of [ACCOUNTS.A2.name, ids.A2, 'WBPRB26R0000002']) {
      expect(text).not.toContain(value);
    }
    expect(await contact.rows()).toHaveLength(0);

    // The right number: 1 row.
    await field(page, 'New mobile number').fill(N1);
    await press(page, SEND);
    await expect(page.getByRole('heading', { name: 'The request is open' })).toBeFocused();
    expect(await contact.rows()).toHaveLength(1);
    for (const url of urls.pages) expect(url).toMatch(FLOW_URL);
    await expectNoSecrets(world, urls.requests, [`"${right}"`]);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-105-81 (replace) an open request needs a confirmation to replace it', async ({
  browser,
  world,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const page = await signedIn(browser, world, 'PA1');
  try {
    const path = `/contact-changes/candidates/${ids.A1}`;
    await page.goto(path);
    await fillForm(page, '9876522222');
    await press(page, SEND);
    await expect(page.getByRole('heading', { name: 'The request is open' })).toBeFocused();

    await page.getByRole('link', { name: 'Show the requests of this candidate' }).click();
    await expect(page.getByText('This candidate has an open request.')).toBeVisible();
    await fillForm(page, N1);
    await press(page, SEND);
    const panel = page.getByRole('region', { name: 'Replace the open request?' });
    await expect(panel).toContainText('ANITA ROY');
    await expect(panel).toContainText('31 Dec 2026, 12:00 IST');
    expect(await contact.rows()).toHaveLength(1);
    await transitionsDone(page);
    await expectNoAxeViolations(page);
    await panel.getByRole('button', { name: 'Replace the open request', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'The request is open' })).toBeFocused();
    const rows = await contact.rows();
    expect(rows.map((row) => [row.state, row.end_reason, row.new_mobile]).sort()).toEqual([
      ['invalid', 'replaced', '9876522222'],
      ['waiting', null, N1],
    ]);
  } finally {
    await page.context().close();
  }
});
