// The area field in the browser (R1-87): the value of the profile is shown read-only in the form
// (TC-R1-87-70), the drive card names the subdivisions, not their codes, in English and in Bengali
// (TC-R1-87-71, Review Focus line 4), and a submitted application keeps the value of its snapshot
// after the permanent address of the profile changes (TC-R1-87-72). The test data is synthetic.
import type { DraftView } from '@prb/application/form';
import { mergeTests, type Locator, type Page, type Response } from '@playwright/test';
import { card, test as appsBase } from '../applications/applications-world';
import { ORIGIN } from '../world';
import { bothFiles, submitByRequest } from './submit-world';
import {
  ADDR_HILL,
  ADDR_PLAIN,
  EFR,
  EFR_APPLY,
  EFR_NAME,
  EFR_NAME_BN,
  T_EFR,
  expect,
  test,
} from './area-world';

const appsTest = mergeTests(test, appsBase);

const HILL_LABEL = 'Permanent address in a hill area';
const CODES = /\b(55|56|58|68)\b/;
const BN_CODES = /[৫৬][৫৬৮]/;

function main(page: Page): Locator {
  return page.getByRole('main');
}

/** The card of the drive list whose h2 is the name. */
function driveCard(page: Page, name: string): Locator {
  return main(page)
    .locator('article')
    .filter({ has: page.getByRole('heading', { level: 2, name, exact: true }) });
}

async function switchTo(page: Page, name: string): Promise<void> {
  const group = page.getByRole('group', { name: /^(Language|ভাষা)$/ });
  await group.getByRole('link', { name, exact: true }).click();
}

test.describe('the area field of the profile', () => {
  // Each test saves the profile sections at the real time (the education years of EDU1 are after
  // the clock of EFR), then moves the clock into the window of EFR.
  test.beforeEach(async ({ area }) => {
    await area.drive();
  });

  test('TC-R1-87-70 the area value is read-only in the form, with its source', async ({
    page,
    drives,
    apply,
    area,
  }) => {
    await area.cand(page, ADDR_HILL);
    await drives.setClock(T_EFR);
    expect((await apply.draft(page, EFR)).status()).toBe(201);
    await page.goto(EFR_APPLY);

    const field = main(page).locator('#hill_area');
    await expect(field.locator('.rb-label')).toHaveText(HILL_LABEL);
    await expect(field.locator('.rb-rofield-value')).toHaveText('Yes');
    // The group of the profile values (R1-59 layout A): the heading "From your profile" and the
    // link "Edit profile"; the field is in this group.
    const head = main(page)
      .locator('.rb-grouphead')
      .filter({
        has: page.getByRole('heading', { level: 3, name: 'From your profile', exact: true }),
      });
    await expect(head).toHaveCount(1);
    await expect(head.getByRole('link', { name: 'Edit profile' })).toHaveAttribute(
      'href',
      '/profile',
    );
    // No control that the candidate can change.
    await expect(page.locator('[name="hill_area"]')).toHaveCount(0);
    await expect(field.locator('input, select, textarea')).toHaveCount(0);
    await expect(field.getByRole('radio')).toHaveCount(0);
    // The Bengali answer is a control of the candidate.
    const bengali = main(page).getByRole('group', {
      name: 'Can read and write Bengali',
      exact: true,
    });
    await expect(bengali.getByRole('radio')).toHaveCount(2);
  });

  test('TC-R1-87-71 the drive card names the subdivisions, not the codes', async ({
    page,
    drives,
    area,
  }) => {
    await area.cand(page, ADDR_PLAIN);
    await drives.setClock(T_EFR);
    const fonts: Response[] = [];
    page.on('response', (response) => {
      if (response.request().resourceType() === 'font') fonts.push(response);
    });

    await page.goto('/drives');
    const card = driveCard(page, EFR_NAME);
    await expect(card).toHaveCount(1);
    for (const name of ['Darjeeling', 'Kurseong Sub-Division', 'Kalimpong Sub-Division', 'Mirik']) {
      await expect(card, name).toContainText(name);
    }
    const english = await card.innerText();
    expect(english).not.toMatch(CODES);
    expect(english).not.toMatch(BN_CODES);
    expect(english).not.toContain('hill_area');

    await switchTo(page, 'বাংলা');
    await expect(page).toHaveURL(`${ORIGIN}/bn/drives`);
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    const bnCard = driveCard(page, EFR_NAME_BN);
    await expect(bnCard).toHaveCount(1);
    await expect(bnCard).toContainText('দার্জিলিং');
    await expect(bnCard).toContainText('কালিম্পং');
    const bengali = await bnCard.innerText();
    expect(bengali).not.toMatch(CODES);
    expect(bengali).not.toMatch(BN_CODES);
    expect(bengali).not.toContain('hill_area');

    // The Bengali text shows correctly (the checks of TC-R1-14-59): the Bengali font of the
    // portal, no text cut, no replacement character.
    const rule = bnCard.locator('.rb-checks dt').filter({ hasText: 'দার্জিলিং' });
    await expect(rule).toHaveCount(1);
    const font = await rule.evaluate((node) => getComputedStyle(node).fontFamily);
    expect(font).toMatch(/^"?Noto Sans Bengali/);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(fonts.filter((response) => response.url().includes('bengali')).length).toBeGreaterThan(
      0,
    );
    const cut = await bnCard
      .locator('h2, dt, dd')
      .evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent),
      );
    expect(cut).toStrictEqual([]);
    expect(bengali).not.toContain('�');
  });

  appsTest(
    'TC-R1-87-72 a submitted application keeps its value after an address change',
    async ({ page, drives, apply, upload, area, apps }) => {
      await area.cand(page, ADDR_HILL);
      await drives.setClock(T_EFR);
      expect((await apply.draft(page, EFR)).status()).toBe(201);
      expect((await apply.save(page, 'personal', 1, { bengali: false }, EFR)).status()).toBe(200);
      await bothFiles(page, upload, EFR);
      await submitByRequest(page, EFR);

      // The permanent address moves to the police station 433 (subdivision 57) on the profile page.
      await page.goto('/profile');
      await page.getByRole('link', { name: 'Edit address', exact: true }).click();
      await expect(page).toHaveURL(/\?edit=address#address$/);
      await page
        .getByLabel('Confirm state of permanent residence')
        .selectOption({ label: 'West Bengal' });
      await page.getByLabel('Police station').first().selectOption({ label: 'Khoribari' });
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page).toHaveURL(`${ORIGIN}/profile?saved=address#address`);
      await expect(main(page)).toContainText('Khoribari');
      await expect(main(page)).not.toContainText('Sadar');

      // My applications (after the summary copy), then the submitted application.
      await apps.copy();
      await page.goto('/applications');
      await expect(
        card(page, EFR_NAME).getByText('Submitted – complete', { exact: true }),
      ).toBeVisible();
      await page.goto(EFR_APPLY);
      await expect(main(page).locator('#rb-apply-section-title')).toHaveText(
        'Application submitted',
      );
      const answer = main(page)
        .locator('div')
        .filter({ has: page.getByText(HILL_LABEL, { exact: true }) })
        .last();
      await expect(answer).toContainText('Yes');
      await expect(main(page)).not.toContainText('Khoribari');
      // The page of a submitted application shows no address (R1-16 P13); the view that it reads
      // has the profile of the snapshot: the old police station.
      const res = await page.request.get(`/candidate/v1/drives/${EFR}/application`);
      expect(res.status()).toBe(200);
      const view = (await res.json()) as DraftView;
      expect(view.values.hill_area).toBe(true);
      // The profile of the view is the snapshot of the submit (R1-61 P12).
      expect(view.profile.address?.permanent.policeStation?.nameEn).toBe('Sadar');
      expect(view.profile.address?.permanent.subdivision?.code).toBe('55');
      expect(JSON.stringify(view)).not.toContain('Khoribari');
    },
  );
});
