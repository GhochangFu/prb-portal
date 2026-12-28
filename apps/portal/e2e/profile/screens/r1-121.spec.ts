// The small points of the portal (R1-121) in the browser: the choices of each drive file at 3
// widths, and the submitted page and the start page of a drive that is not open with axe, with the
// keyboard and at the narrow width. The accounts and the data are synthetic.
import { t } from '@prb/ui';
import type { Page } from '@playwright/test';
import { THEMES, V375, V768, axeViolations, setDisplayCookies } from '../../helpers';
import { T2 } from '../drives/drives-world';
import { DE, E1, E_SUBMIT, expect, test } from '../drives/edit-world';
import { cutTexts } from '../drives/layout-world';
import { P1, T1 } from '../drives/upload-world';
import { ORIGIN } from '../world';

const V1366 = { width: 1366, height: 768 };
const LANGS = ['en', 'bn'] as const;
/** Old enough and young enough for each drive of drives/ at its open dates. */
const PERSON = { ...P1, dob: '2000-06-15' };

/** Each drive file of drives/, its open time and its step with the choices. */
const FILES = [
  { code: 'kp_si_2023', version: 1, at: T2, step: 'post' },
  { code: 'kp_cons_2024', version: 1, at: T1, step: 'service' },
  { code: 'kp_cons_2024', version: 2, at: T1, step: 'service' },
  { code: 'wbp_cons_2024', version: 1, at: T1, step: 'service' },
  { code: 'wbp_cons_2024', version: 2, at: T1, step: 'service' },
  { code: 'wbp_si_2024', version: 1, at: T1, step: 'post' },
  { code: 'wbp_si_2024', version: 2, at: T1, step: 'post' },
] as const;

async function noSideScroll(page: Page, at: string): Promise<void> {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra, `${at} side scroll`).toBeLessThanOrEqual(0);
}

for (const { code, version, at: time, step } of FILES) {
  test(`TC-R1-121-08 the choices of ${code} v${String(version)} at 375, 768 and 1366 px`, async ({
    page,
    drives,
    apply,
  }) => {
    test.setTimeout(60_000);
    await drives.setClock(time);
    await drives.seedD4();
    if (version === 2) await drives.publishV2(code);
    await drives.cand(page, PERSON);
    expect((await apply.draft(page, code)).status()).toBe(201);
    for (const lang of LANGS) {
      for (const viewport of [V375, V768, V1366]) {
        const at = `${lang} ${String(viewport.width)}`;
        await page.setViewportSize(viewport);
        await page.goto(`${lang === 'bn' ? '/bn' : ''}/drives/${code}/apply?section=${step}`);
        await expect(page.locator('main .rb-fieldgrid .rb-choices').first(), at).toBeVisible();
        const lists = await page
          .locator('main .rb-fieldgrid > :has(.rb-choices input[type="radio"])')
          .evaluateAll((items) =>
            items.map((item) => ({
              name: item.querySelector('input')?.name ?? '',
              choices: item.querySelectorAll('input[type="radio"]').length,
              share:
                item.getBoundingClientRect().width /
                (item.parentElement?.getBoundingClientRect().width ?? 0),
            })),
          );
        expect(lists.length, at).toBeGreaterThan(0);
        for (const { name, choices, share } of lists) {
          // R1-141: a list that shows more fields has the full row; a question with a long help text
          // has 2 columns, which is the full row below 1200 px.
          const longHelp = version === 2 && name === 'nco';
          const full = choices > 4 || name === 'service_group';
          if (full || viewport.width < 768 || (longHelp && viewport.width < 1200)) {
            expect(share, `${at} ${name}`).toBeGreaterThan(0.99);
          } else if (longHelp) {
            expect(share, `${at} ${name}`).toBeGreaterThan(0.6);
            expect(share, `${at} ${name}`).toBeLessThan(0.7);
          } else {
            expect(share, `${at} ${name}`).toBeLessThan(viewport.width < 1200 ? 0.5 : 0.34);
          }
        }
        expect(await cutTexts(page, 'main .rb-choice'), `${at} cut`).toEqual([]);
        await noSideScroll(page, at);
      }
    }
  });
}

test('TC-R1-121-11 the submitted page with the edit dates, and the page of a closed drive', async ({
  page,
  drives,
  edit,
}) => {
  test.setTimeout(180_000);
  await drives.setClock(E_SUBMIT);
  await drives.seedD4();
  await edit.drive(DE);
  await edit.submitted(page, E1);
  const closed = '/drives/kp_si_2023/apply';
  for (const theme of THEMES) {
    await setDisplayCookies(page.context(), { theme }, ORIGIN);
    for (const lang of LANGS) {
      const prefix = lang === 'bn' ? '/bn' : '';
      for (const viewport of [V1366, V375]) {
        const at = `${theme} ${lang} ${String(viewport.width)}`;
        await page.setViewportSize(viewport);
        await page.goto(`${prefix}/drives/${DE}/apply`);
        const period = page.locator('.rb-submitted .rb-submitted-edit');
        await expect(period.locator('time'), at).toHaveCount(2);
        await expect(period.locator('a, button, input'), at).toHaveCount(0);
        expect(await cutTexts(page, '.rb-submitted p, .rb-submitted time'), at).toEqual([]);
        await noSideScroll(page, at);
        expect(await axeViolations(page), `${at} submitted`).toEqual([]);

        await page.goto(`${prefix}${closed}`);
        const link = page
          .getByRole('main')
          .getByRole('link', { name: t(lang, 'applications.empty.action'), exact: true });
        await expect(link, at).toBeVisible();
        expect(await cutTexts(page, 'main .rb-notice p, main .rb-notice a'), at).toEqual([]);
        await noSideScroll(page, at);
        expect(await axeViolations(page), `${at} closed`).toEqual([]);
      }
      // The first Tab stop of the content is the link, and Enter opens the advertisements.
      const link = page.locator('main .rb-notice a');
      await page.locator('main').evaluate((main) => {
        main.tabIndex = -1;
        main.focus();
      });
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(`${ORIGIN}${prefix}/drives`);
    }
  }
});
