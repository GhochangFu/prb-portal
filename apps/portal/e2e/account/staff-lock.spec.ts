// The staff lock on the portal (R1-116, TC-R1-116-48): the open page of a candidate from before the
// lock goes to the log-in page, and only the right password shows the text of the lock, in the
// language of the page. The services have no admin group: the lock is 1 update of the account as the
// superuser with no trigger (a test seed). reset() of the profile world removes the account.
import type { Page } from '@playwright/test';
import pg from 'pg';
import { findReflowProblems } from '@prb/ui/testing';
import { axeViolations, setDisplayCookies } from '../helpers';
import { readState } from '../profile/state';
import { A1, ORIGIN } from '../profile/world';
import { textOf, type Lang } from './contact-request-world';
import { logInOnPage, logInStatus, summary } from './flows';
import { record } from './recorder';
import { expect, test } from './support';

const WRONG = 'Wrong-Password-1';
const LOCK_REASON = 'Taken over, ticket 7120';
const LOCK_TEXT: Record<Lang, string> = {
  en: 'You cannot log in to this account now. Contact the WBPRB helpdesk.',
  bn: 'আপনি এখন এই অ্যাকাউন্টে লগ ইন করতে পারবেন না। WBPRB হেল্পডেস্কে যোগাযোগ করুন।',
};

async function lockAccount(accountId: string): Promise<void> {
  const client = new pg.Client({ connectionString: readState()?.env.PRB_E2E_ADMIN_URL });
  client.on('error', () => undefined);
  await client.connect();
  try {
    await client.query('set session_replication_role = replica');
    const { rowCount } = await client.query(
      'update public.candidate_account set staff_locked_at = now(), staff_locked_by = gen_random_uuid(), staff_lock_reason = $2, staff_access_ended_at = now() where id = $1',
      [accountId, LOCK_REASON],
    );
    expect(rowCount).toBe(1);
  } finally {
    await client.end();
  }
}

// The text of the local storage and of the session storage of the page.
const storageOf = (page: Page): Promise<string> =>
  page.evaluate(() =>
    JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)]),
  );

test('TC-R1-116-48 a locked candidate sees "Contact the WBPRB helpdesk" only after the right password', async ({
  page,
  world,
  accounts,
}) => {
  test.setTimeout(180_000);
  const { id } = await world.seedAccount(A1);
  await world.logIn(page, A1);
  const rec = record(page.context());
  rec.addSecret(A1.password);
  const main = page.getByRole('main');
  await page.goto('/account/change-mobile');
  await main.locator('#new-value').fill('9876500021');
  await main.getByRole('button', { name: 'Continue', exact: true }).click();
  await lockAccount(id);

  // The open page from before the lock.
  await main.getByRole('button', { name: 'Send OTP', exact: true }).click();
  await expect(page).toHaveURL(/\/log-in\?returnTo=/);
  await logInOnPage(page, A1.mobile, A1.password);
  await expect(summary(page)).toContainText(LOCK_TEXT.en);

  for (const [lang, path] of [
    ['en', '/log-in'],
    ['bn', '/bn/log-in'],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    expect(await logInStatus(page, A1.mobile, WRONG)).toBe(401);
    await expect(summary(page)).toContainText(textOf(lang, 'account.error.loginFailed'));
    await expect(main).not.toContainText(LOCK_TEXT[lang]);

    expect(await logInStatus(page, A1.mobile, A1.password)).toBe(403);
    await expect(summary(page)).toContainText(LOCK_TEXT[lang]);
    await expect(main).not.toContainText(LOCK_REASON);
    await expect(main).not.toContainText(textOf(lang, 'account.error.loginLockedLater'));
    // TC-R1-116-49: the text of the lock in Light and Dark at 1366 px and 375 px.
    for (const theme of ['light', 'dark'] as const) {
      await setDisplayCookies(page.context(), { theme }, ORIGIN);
      for (const width of [1366, 375]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        expect(await logInStatus(page, A1.mobile, A1.password)).toBe(403);
        await expect(summary(page)).toContainText(LOCK_TEXT[lang]);
        const where = `${lang} ${theme} ${String(width)} px`;
        expect(await axeViolations(page), where).toEqual([]);
        expect(await page.evaluate(findReflowProblems, width), where).toEqual([]);
      }
    }
    const { origin, pathname } = new URL(page.url());
    expect(origin + pathname).toBe(`${ORIGIN}${path}`);
    for (const text of [page.url(), await storageOf(page)]) {
      for (const value of [A1.mobile, A1.password, WRONG]) expect(text).not.toContain(value);
    }
  }
  await rec.expectNoLeak(await accounts.logs());
});
