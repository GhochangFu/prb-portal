// Rule D5 in the browser (R1-61): an old profile shows the notice of the personal details, the drive list and the start
// of an application do not wait for them (TC-R1-61-106), and the profile pages and the profile
// route give nothing with no session (TC-R1-61-112).
import { ORIGIN, A1 } from './world';
import { en } from './legacy-texts';
import { DBW, T1, expect, test } from './drives/apply-world';

const NAME = 'WBP Constable / Lady Constable 2024';
const LOG_IN_URL = '/log-in?returnTo=%2Fprofile';
// The texts of the profile of A1 and of the OLD row that the answers must not have.
const PROFILE_TEXTS = ['ANANYA', 'SUBRATA', 'MITA MONDAL', '9876500001', 'Ushagram', '713303'];

test.describe('rule D5 in the browser', () => {
  test('TC-R1-61-106 an old profile: the notice, the drives and the start', async ({
    page,
    world,
    drives,
    apply,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await drives.seedD4();
    await drives.setClock(T1);
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);

    // The profile page: 1 notice with a link to its form. The education has no notice (R1-153).
    await page.goto('/profile');
    await expect(page.getByText(en('profile.pending.personal'))).toBeVisible();
    await expect(page.locator('main .rb-notice-warning')).toHaveCount(1);
    await expect(
      page.locator('main').getByRole('link', { name: 'Edit personal details' }).first(),
    ).toHaveAttribute('href', '?edit=personal#personal');

    // The drive list: no notice of an incomplete profile, and the card has the badge and the
    // start button.
    await page.goto('/drives');
    await expect(page.getByText('Your profile is not complete')).toHaveCount(0);
    const card = page.locator('main article').filter({ hasText: NAME });
    await expect(card).toHaveCount(1);
    await expect(card.locator('.rb-checks .rb-rule-ok').first()).toHaveText('Meets the rule');
    await expect(card.locator('.rb-rule-no')).toHaveCount(0);
    const start = card.getByRole('link', { name: /Start application/ });
    await expect(start).toBeVisible();

    // The start goes to step 1 of the form.
    await start.click();
    await expect(page).toHaveURL(`${ORIGIN}/drives/${DBW}/apply`);
    await page.getByRole('button', { name: 'Start application' }).click();
    await expect(
      page.getByRole('main').getByRole('heading', { level: 2, name: 'Personal details' }),
    ).toBeVisible();
    expect((await apply.draftCounts()).drafts).toBe(1);
  });

  test('TC-R1-61-112 no session', async ({ page, world }) => {
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);

    // The page: a redirect to the log-in page, and no profile value in the answer or the page.
    const first = await page.request.get('/profile', { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(first.status());
    expect(first.headers().location).toBe(LOG_IN_URL);
    const bodyText = await first.text();
    await page.goto('/profile');
    await expect(page).toHaveURL(`${ORIGIN}${LOG_IN_URL}`);
    const finalText = await page.content();
    for (const text of PROFILE_TEXTS) {
      expect(bodyText, text).not.toContain(text);
      expect(finalText, text).not.toContain(text);
    }

    // The route: 401 and no profile value.
    const put = await page.request.put('/candidate/v1/profile/personal', {
      headers: { origin: ORIGIN },
      data: {
        version: 5,
        fatherName: 'Subrata Mondal',
        motherName: 'Mita Mondal',
        gender: 'female',
        category: 'OBC',
        maritalStatus: 'unmarried',
        husbandName: null,
        religion: null,
        religionOther: null,
        community: null,
        obcCommunity: 'kurmi',
      },
    });
    expect(put.status()).toBe(401);
    const putText = await put.text();
    for (const text of PROFILE_TEXTS) expect(putText, text).not.toContain(text);
    // Nothing changed.
    expect(await world.profileRow(account.id)).toMatchObject({
      version: 5,
      marital_status: null,
    });
  });
});
