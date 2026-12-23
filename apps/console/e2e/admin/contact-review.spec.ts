// The review of the contact change requests in the browser (R1-105 Task 15, TC-R1-105-84): a super
// admin reads the list of the open requests and cancels 1 request with a reason and a
// confirmation; a PRB admin has no list. The requests are made with the admin group.
import { expectNoAxeViolations } from '../helpers';
import {
  contactWorld,
  createRequest,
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
import { session, signedIn, transitionsDone } from './helpdesk-pages';
import { navLinks, tableOf, tableTexts } from './pages';
import { E2E_ORIGIN } from './ports';

const LIST = '/contact-changes/requests';
const CANCEL_REASON = 'The candidate has the phone again';

test.afterEach(async ({ world }) => {
  await contactWorld(world).reset();
});

test('TC-R1-105-84 a super admin sees the open requests and cancels 1 of them', async ({
  browser,
  world,
  control,
  playwright,
}) => {
  test.setTimeout(120_000);
  const contact = contactWorld(world);
  await contact.reset();
  const ids = await contact.accounts();
  const api = await session(world, playwright, 'PA1');
  const both = await createRequest(api, {
    candidateId: ids.A1,
    lost: 'both',
    newMobile: N1,
    newEmail: E1,
  });
  await createRequest(api, { candidateId: ids.A2, lost: 'mobile', newMobile: '9876522222' });
  await createRequest(api, { candidateId: ids.A3, lost: 'email', newEmail: 'new.a3@example.test' });
  await api.dispose();

  const page = await signedIn(browser, world, 'SA1');
  try {
    const urls = urlsOf(page);
    const link = navLinks(page).filter({ hasText: 'Contact change requests' });
    await expect(async () => {
      if (new URL(page.url()).pathname !== LIST) await link.click();
      await expect(page).toHaveURL(`${E2E_ORIGIN}${LIST}`, { timeout: 1000 });
    }).toPass();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contact change requests');
    const { rows } = await tableTexts(tableOf(page, 'Open requests'));
    expect(rows).toHaveLength(3);
    expect(rows.filter((row) => row.includes('Both lost'))).toHaveLength(1);
    for (const row of rows) expect(row).toContain('Waiting');
    await transitionsDone(page);
    await expectNoAxeViolations(page);

    const view = page
      .getByRole('row')
      .filter({ hasText: 'Both lost' })
      .getByRole('link', { name: 'View the request of WBPRB26R0000001', exact: true });
    await view.click();
    await expect(page).toHaveURL(`${E2E_ORIGIN}${LIST}/${both}`);
    await expect(valueOf(page, 'State')).toHaveText('Waiting');
    await expect(valueOf(page, 'Lost')).toHaveText('Both lost');
    await expect(valueOf(page, 'Can be confirmed from')).toHaveText('29 Dec 2026, 12:00 IST');
    await expect(valueOf(page, 'Reference of the proof')).toHaveText(PROOF);
    await expect(valueOf(page, 'Reason of the request')).toHaveText(REASON);
    // The contact values are masked.
    await expect(page.getByRole('main')).not.toContainText(N1);
    await expect(page.getByRole('main')).not.toContainText(E1);
    await transitionsDone(page);
    await expectNoAxeViolations(page);

    // No reason and no confirmation: the 2 errors.
    await press(page, 'Cancel this request');
    const summary = page.locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveText([
      'Enter the reason of the cancel',
      'Confirm that you want to cancel this request',
    ]);
    expect((await contact.rows()).every((row) => row.state === 'waiting')).toBe(true);

    // An old second factor: the code step, and the reason stays.
    await control.clock(T0 + 301_000);
    await field(page, 'Reason of the cancel').fill(CANCEL_REASON);
    const confirm = page.getByRole('checkbox', { name: 'I want to cancel this request' });
    await confirm.check();
    await press(page, 'Cancel this request');
    await field(page, 'Code').fill(await world.code('SA1'));
    await press(page, 'Check the code');
    await expect(field(page, 'Reason of the cancel')).toHaveValue(CANCEL_REASON);
    await expect(confirm).toBeChecked();
    await press(page, 'Cancel this request');

    await expect(page).toHaveURL(`${E2E_ORIGIN}${LIST}/${both}?notice=cancelled`);
    await expect(valueOf(page, 'State')).toHaveText('Cancelled');
    await expect(valueOf(page, 'Reason of the cancel')).toHaveText(CANCEL_REASON);
    await expect(page.locator('main form')).toHaveCount(0);
    expect((await contact.rows()).filter((row) => row.state === 'cancelled')).toHaveLength(1);

    // The open requests are 2 now; all the requests show the cancelled one.
    await page.getByRole('link', { name: 'Back to the list', exact: true }).click();
    await expect(tableOf(page, 'Open requests').locator('tbody tr')).toHaveCount(2);
    await page.getByRole('link', { name: 'Show all requests', exact: true }).click();
    await expect(tableOf(page, 'All requests').locator('tbody tr')).toHaveCount(3);
    await expect(tableOf(page, 'All requests')).toContainText('Cancelled');
    await expectNoSecrets(world, urls.requests, [CANCEL_REASON]);
  } finally {
    await page.context().close();
  }
});

test('TC-R1-105-84 (access) a PRB admin has no menu entry and no page for the list', async ({
  browser,
  world,
}) => {
  await contactWorld(world).reset();
  const page = await signedIn(browser, world, 'PA1');
  try {
    await expect(navLinks(page).filter({ hasText: 'Contact changes' })).toHaveCount(1);
    await expect(navLinks(page).filter({ hasText: 'Contact change requests' })).toHaveCount(0);
    for (const path of [LIST, `${LIST}/0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4`]) {
      const answer = await page.goto(path);
      expect(answer?.status(), path).toBe(403);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(NO_ACCESS);
    }
  } finally {
    await page.context().close();
  }
});
