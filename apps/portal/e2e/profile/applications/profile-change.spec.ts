// The messages about a changed profile in the browser (R1-147, owner decision of 2026-12-29): 1
// submitted application and 1 draft of an open drive, then a change of the profile. The summary rows
// come from the real copy. The test data is synthetic.
import type { BrowserContext, Page } from '@playwright/test';
import { THEMES, V1280, V390, allowAxeTime, axeViolations, setDisplayCookies } from '../../helpers';
import { CONF, SI, changePersonalByApi, submitted } from '../drives/submit-world';
import { ORIGIN } from '../world';
import { NAMES, T1, expect, test } from './applications-world';

// 10 minutes after the submit and the start of the draft: the session is still open.
const LATER = '2024-03-10T06:40:00.000Z';
const KEPT = 'Your submitted application WC240000001 did not change.';
const CHANGED =
  'Your profile changed after you started this application. Check your details before you submit.';

/** axe and the width of the page at 390 px and 1280 px, in the 3 themes. PRB_SHOTS: the pictures. */
async function checkLook(page: Page, context: BrowserContext, name: string): Promise<void> {
  for (const theme of THEMES) {
    await setDisplayCookies(context, { theme, size: '100' }, ORIGIN);
    for (const size of [V390, V1280]) {
      await page.setViewportSize(size);
      await page.reload();
      // Light is the page with no attribute.
      const shown = page.locator(
        theme === 'light' ? 'html:not([data-theme])' : `[data-theme=${theme}]`,
      );
      await expect(shown).toHaveCount(1);
      // A button is disabled until the page is ready, and its colours then change with a transition:
      // axe must see the end of it.
      for (const button of await page.locator('main button[type="submit"]').all()) {
        await expect(button).toBeEnabled();
      }
      await page.evaluate(() =>
        Promise.allSettled(document.getAnimations().map((animation) => animation.finished)),
      );
      expect(await axeViolations(page), `${name} ${theme} ${String(size.width)}`).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `${name} ${theme}`,
      ).toBeLessThanOrEqual(size.width);
      if (process.env.PRB_SHOTS !== undefined) {
        await page.screenshot({
          path: `${process.env.PRB_SHOTS}/${name}-${theme}-${String(size.width)}.png`,
          fullPage: true,
        });
      }
    }
  }
  await setDisplayCookies(context, { theme: 'light', size: '100' }, ORIGIN);
}

test('TC-R1-147-40 a submitted application, a draft and a change of the profile', async ({
  page,
  context,
  drives,
  apply,
  upload,
  apps,
}) => {
  allowAxeTime();
  test.slow();
  await drives.setClock(T1);
  await submitted(page, drives, apply, upload);
  expect((await apply.draft(page, SI)).status()).toBe(201);
  await apps.copy();

  // Before the change the draft has no message.
  await page.goto(`/drives/${SI}/apply`);
  await expect(page.locator('#rb-apply-section-title')).toBeVisible();
  await expect(page.getByText(CHANGED)).toHaveCount(0);

  // Message 1: before the save.
  await drives.setClock(LATER);
  await page.goto('/profile?edit=personal#personal');
  const notice = page.locator('form .rb-notice-info');
  await expect(notice.locator('li')).toHaveText([
    `${NAMES.wbp_cons_2024}: WC240000001`,
    NAMES.wbp_si_2024,
  ]);
  await expect(notice).toContainText('Your submitted applications will not change:');
  await expect(notice).toContainText('New applications will use the new details.');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const [noticeBox, saveBox] = [await notice.boundingBox(), await save.boundingBox()];
  expect((noticeBox?.y ?? 0) + (noticeBox?.height ?? 0)).toBeLessThan(saveBox?.y ?? 0);
  await checkLook(page, context, '1-before');

  // Message 2: after the save, with no window that asks again.
  await page.reload();
  await page.getByLabel("Father's name").fill('SUBRATA K MONDAL');
  await expect(async () => {
    await save.click();
    await expect(page).toHaveURL(/\?saved=personal/, { timeout: 2000 });
  }).toPass();
  await expect(page.locator('.rb-profile-saved')).toHaveText(`Personal details saved. ${KEPT}`);
  await checkLook(page, context, '2-after');

  // Message 3: the submitted application keeps the details of the submit.
  await page.goto(CONF);
  await expect(
    page.getByText(
      'This application has your details as on 10 March 2024. A later change of your profile does not change it.',
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByText(CHANGED)).toHaveCount(0);
  // The text is true: the stored copy has the old name.
  const stored = await page.request.get('/candidate/v1/drives/wbp_cons_2024/application');
  expect(await stored.json()).toMatchObject({ applicant: { fatherName: 'SUBRATA MONDAL' } });
  await checkLook(page, context, '3-submitted');

  // Message 4: the draft uses the new details.
  await page.goto(`/drives/${SI}/apply`);
  await expect(page.getByText(CHANGED, { exact: true })).toBeVisible();
  await checkLook(page, context, '4-draft');
});

test('TC-R1-147-40 the Bengali pages and the change of the mobile number', async ({
  page,
  context,
  drives,
  apply,
  upload,
  apps,
}) => {
  allowAxeTime();
  test.slow();
  await drives.setClock(T1);
  await submitted(page, drives, apply, upload);
  expect((await apply.draft(page, SI)).status()).toBe(201);
  await apps.copy();
  await drives.setClock(LATER);
  await changePersonalByApi(page, { fatherName: 'SUBRATA K MONDAL' });

  await page.goto('/bn/profile?edit=address#address');
  const notice = page.locator('form .rb-notice-info');
  await expect(notice.locator('.rb-id')).toHaveText('WC240000001');
  await expect(notice).toContainText('নতুন আবেদনে নতুন তথ্য ব্যবহার করা হবে।');
  await checkLook(page, context, '5-before-bn');
  await page.goto('/bn/profile?edit=aadhaar#personal');
  await expect(notice).toHaveText(/আধার নম্বর থাকে না/);

  await page.goto('/bn/profile?saved=personal#personal');
  await expect(page.locator('.rb-profile-saved')).toContainText('WC240000001');
  await checkLook(page, context, '6-after-bn');
  await page.goto(`/bn${CONF}`);
  await expect(page.getByText('১০ মার্চ ২০২৪ তারিখে আপনার যে তথ্য ছিল')).toBeVisible();
  await page.goto(`/bn/drives/${SI}/apply`);
  await expect(page.getByText('আপনার প্রোফাইল বদলেছে')).toBeVisible();
  await checkLook(page, context, '7-draft-bn');

  await page.goto('/account/change-mobile');
  await expect(notice.locator('.rb-id')).toHaveText('WC240000001');
  await checkLook(page, context, '8-mobile');
});
