// Guard tests of R1-59 on the unchanged tree and after the change: no page and no candidate value
// with no session (TC-R1-59-09), the session lost before a save (TC-R1-59-36), and the sizes of
// the other portal screens (TC-R1-59-45). With R1_59_RECORD=1, TC-R1-59-45 writes its baseline.
import { readFile, writeFile } from 'node:fs/promises';
import { V1280 } from '../../helpers';
import { ORIGIN } from '../world';
import { DBW, P1, T1, expect, test } from './apply-world';
import { draftD1, draftD2, fillService, W } from './layout-world';
import { readPageSizes, type PageSizes } from './sizes';

const SIZES = new URL('../baseline/r1-59-sizes.json', import.meta.url);

test.describe('R1-59 guard tests', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-59-09 no session: no page and no candidate value', async ({
    browser,
    drives,
    apply,
  }) => {
    const setup = await browser.newContext({ baseURL: ORIGIN });
    await draftD2(await setup.newPage(), drives, apply, P1);
    await setup.close();

    const other = await browser.newContext({ baseURL: ORIGIN });
    const cases: readonly (readonly [string, string])[] = [
      [W, '/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply'],
      [`${W}?section=service`, '/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply'],
      [`/bn${W}`, '/bn/log-in?returnTo=%2Fbn%2Fdrives%2Fwbp_cons_2024%2Fapply'],
    ];
    for (const [path, location] of cases) {
      const answer = await other.request.get(path, { maxRedirects: 0 });
      expect(answer.status(), path).toBeGreaterThanOrEqual(300);
      expect(answer.status(), path).toBeLessThan(400);
      expect(answer.headers().location, path).toBe(location);
      const body = await answer.text();
      for (const word of [
        'CONLADYCON24',
        '₹170',
        'Draft saved',
        'Eligibility check',
        'Home Guard',
        'ANANYA',
        '1995',
      ]) {
        expect(body, `${path} ${word}`).not.toContain(word);
      }
    }
    await other.close();
  });

  test('TC-R1-59-36 session lost before a save', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(
      page.getByRole('main').getByRole('heading', { level: 2, name: 'Service', exact: true }),
    ).toBeVisible();
    await fillService(page);
    const before = (await apply.driveEvents('application.draft_saved')).length;
    await page.context().clearCookies();
    const answer = page.waitForResponse((response) => response.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    expect((await answer).status()).toBe(401);
    await expect(page).toHaveURL(`${ORIGIN}/log-in?returnTo=%2Fdrives%2Fwbp_cons_2024%2Fapply`);
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(2);
    expect((await apply.driveEvents('application.draft_saved')).length - before).toBe(0);
  });

  test('TC-R1-59-45 other portal screens keep their sizes', async ({ page, drives }) => {
    await page.setViewportSize(V1280);
    await drives.cand(page, P1);

    await page.goto('/profile');
    await page.getByRole('link', { name: 'Edit personal details', exact: true }).click();
    await expect(page).toHaveURL(/\?edit=personal#personal$/);
    await expect(page.locator('main form')).toBeVisible();
    await expect(page.getByLabel("Father's name")).toBeVisible();
    const profile: PageSizes = await page.evaluate(readPageSizes);

    await page.goto('/drives');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('main article').first()).toBeVisible();
    const drivesPage: PageSizes = await page.evaluate(readPageSizes);

    const record = { profile, drives: drivesPage };
    if (process.env.R1_59_RECORD === '1') {
      await writeFile(SIZES, `${JSON.stringify(record, null, 2)}\n`);
    } else {
      expect(record).toEqual(JSON.parse(await readFile(SIZES, 'utf8')) as unknown);
    }
    // TC-R1-78-53 (revamp §6.5): the profile form is in layout A: the strip, the section list, the
    // form card, the 2 field grids of the personal form and the 4 read cards (old: 0). R1-93: and
    // the field grid of the state of permanent residence.
    expect(profile.compactCount).toBe(10);
    // TC-R1-62-31 (revamp §6.5): the Advertisements list is in layout A, 1 rb-compact card for
    // each of the 3 drives of T1 (old: 0).
    expect(drivesPage.compactCount).toBe(3);
    // TC-R1-78-53: the compact inputs of layout A (old: 48; R1-96: 32 -> 38).
    expect(profile.inputHeight).toBe(38);
  });
});
