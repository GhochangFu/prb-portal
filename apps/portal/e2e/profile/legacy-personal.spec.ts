// The legacy fields of the personal details in the browser (R1-61): the marital status and the
// husband's name (TC-R1-61-100), the religion (TC-R1-61-101), the community (TC-R1-61-102), the
// name hint and the contact notes (TC-R1-61-105) and the full flow with a reload (TC-R1-61-107).
import type { Locator, Page } from '@playwright/test';
import { V1280 } from '../helpers';
import { BENGALI_LETTER, RELIGION_NAMES, bn, codePoints, en } from './legacy-texts';
import { rowValue } from './page-helpers';
import { A1 } from './world';
import { expect, test } from './fixtures';

const PERSONAL_PUT = '/candidate/v1/profile/personal';

function save(page: Page): Locator {
  return page.getByRole('button', { name: 'Save', exact: true });
}

// The requests of the page for the personal PUT, counted with page.on('request').
function personalPuts(page: Page): { count: () => number } {
  let puts = 0;
  page.on('request', (request) => {
    if (request.method() === 'PUT' && new URL(request.url()).pathname === PERSONAL_PUT) puts += 1;
  });
  return { count: () => puts };
}

async function optionTexts(select: Locator): Promise<string[]> {
  return (await select.locator('option').allTextContents()).map((text) => text.normalize('NFC'));
}

test.describe('the legacy fields of the personal details', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(V1280);
  });

  test('TC-R1-61-100 the marital status and the husband name in the form', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);
    await page.goto('/profile');
    await page
      .locator('#personal')
      .getByRole('link', { name: 'Edit personal details', exact: true })
      .click();
    await expect(page).toHaveURL(/\?edit=personal#personal$/);

    const status = page.getByLabel('Marital status');
    await expect(status).toBeVisible();
    await expect(page.locator('label[for="maritalStatus"] .rb-req')).toHaveCount(1);
    expect(await optionTexts(status)).toEqual(['Select marital status', 'Unmarried', 'Married']);
    // The husband's name is not in the page until Married.
    const husband = page.getByLabel("Husband's name in full");
    await expect(page.locator('#husbandName')).toHaveCount(0);
    await expect(husband).toHaveCount(0);

    await status.selectOption({ label: 'Married' });
    await expect(husband).toBeVisible();
    // No "*" on its label, and it is the next field after the select (the keyboard order).
    await expect(page.locator('label[for="husbandName"] .rb-req')).toHaveCount(0);
    await status.focus();
    await page.keyboard.press('Tab');
    await expect(husband).toBeFocused();
    await husband.fill('Rahul Das');

    await status.selectOption({ label: 'Unmarried' });
    await expect(page.locator('#husbandName')).toHaveCount(0);

    const request = page.waitForRequest(
      (r) => r.method() === 'PUT' && new URL(r.url()).pathname === PERSONAL_PUT,
    );
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === PERSONAL_PUT,
    );
    await save(page).click();
    const body = (await request).postDataJSON() as Record<string, unknown>;
    expect(body).toMatchObject({ maritalStatus: 'unmarried', husbandName: null });
    expect((await answer).status()).toBe(200);
    await expect(rowValue(page, 'personal', 'Marital status')).toHaveText('Unmarried');
    await expect(page.getByText("Husband's name in full")).toHaveCount(0);
  });

  test('TC-R1-61-101 the religion and the other text in the form', async ({ page, world }) => {
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);
    await page.goto('/profile?edit=personal');

    await page.getByLabel('Marital status').selectOption({ label: 'Unmarried' });
    const religion = page.locator('#religion');
    await expect(page.locator('label[for="religion"] .rb-req')).toHaveCount(0);
    expect(await optionTexts(religion)).toEqual(['Select religion', ...RELIGION_NAMES]);
    const other = page.getByLabel('Religion (other)');
    await expect(other).toHaveCount(0);

    await religion.selectOption({ label: 'Others' });
    await expect(other).toBeVisible();
    await expect(page.locator('label[for="religionOther"] .rb-req')).toHaveCount(1);
    // Hinduism removes the text field.
    await religion.selectOption({ label: 'Hinduism' });
    await expect(other).toHaveCount(0);
    await religion.selectOption({ label: 'Others' });

    const puts = personalPuts(page);
    // The input has maxlength 30, so the browser cannot type 31 characters: set the value.
    await other.evaluate((input: HTMLInputElement) => {
      input.value = 'A'.repeat(31);
    });
    await save(page).click();
    await expect(
      page.getByText('Your religion must be 30 characters or fewer').first(),
    ).toBeVisible();
    await expect(page.locator('#religionOther-error')).toHaveText(
      'Your religion must be 30 characters or fewer',
    );
    expect(puts.count()).toBe(0);

    await other.fill('Sarna');
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === PERSONAL_PUT,
    );
    await save(page).click();
    expect((await answer).status()).toBe(200);
    await expect(rowValue(page, 'personal', 'Religion')).toHaveText('Others (Sarna)');
  });

  test('TC-R1-61-102 the community rule in the browser and on the server', async ({
    page,
    context,
    world,
  }) => {
    const account = await world.seedAccount(A1);
    await world.seedFull(account.id, {
      category: 'UR',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: null,
    });
    await world.logIn(page, A1);
    const rule = en('profile.error.community.community_category');
    expect(rule).toBe(
      'Rajbansi is allowed only with the category Scheduled Caste (SC). Clear the community, or select SC.',
    );
    await page.goto('/profile?edit=personal');

    // (1) Rajbansi with the category UR: the text on the field, 0 PUT, the focus on the summary.
    const puts = personalPuts(page);
    await page.getByLabel('Community').selectOption({ label: 'Rajbansi' });
    await save(page).click();
    await expect(page.locator('#community-error')).toHaveText(rule);
    expect(puts.count()).toBe(0);
    await expect(page.getByRole('main').getByRole('alert')).toBeFocused();

    // (2) The category SC: saved.
    await page.getByLabel('Category').selectOption('SC');
    const answer = page.waitForResponse(
      (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === PERSONAL_PUT,
    );
    await save(page).click();
    expect((await answer).status()).toBe(200);
    await expect(rowValue(page, 'personal', 'Community')).toHaveText('Rajbansi');
    const stored = await world.profileRow(account.id);
    expect(stored).toMatchObject({ category: 'SC', community: 'rajbansi' });

    // (3) A second tab: the category UR with the community kept. The browser check gives the
    // text on the field; the same body sent straight to the API gives 422 and changes nothing.
    const second = await context.newPage();
    await second.goto('/profile?edit=personal');
    await second.getByLabel('Category').selectOption('UR');
    await second.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(second.locator('#community-error')).toHaveText(rule);
    const refused = await world.api(second).put('personal', {
      version: Number(stored?.version),
      fatherName: 'Subrata Mondal',
      motherName: 'Mita Mondal',
      gender: 'female',
      category: 'UR',
      maritalStatus: 'unmarried',
      husbandName: null,
      religion: null,
      religionOther: null,
      community: 'rajbansi',
    });
    expect(refused.status()).toBe(422);
    expect(await refused.json()).toMatchObject({
      fields: [{ path: 'community', code: 'community_category' }],
    });
    expect(await world.profileRow(account.id)).toMatchObject({
      category: 'SC',
      version: stored?.version,
    });
  });

  test('TC-R1-61-105 the name hint and the contact notes, in English and in Bengali', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);
    const texts = ['profile.hint.name', 'profile.help.mobile', 'profile.help.email'] as const;

    for (const lang of ['en', 'bn'] as const) {
      const text = lang === 'en' ? en : bn;
      const prefix = lang === 'en' ? '' : '/bn';
      await page.goto(`${prefix}/profile`);
      // The read view: the hint under the name, the 2 notes under the mobile number and the e-mail.
      await expect(rowValue(page, 'personal', text('profile.field.name'))).toContainText(
        text('profile.hint.name'),
      );
      await expect(rowValue(page, 'contact', text('profile.field.mobile'))).toContainText(
        text('profile.help.mobile'),
      );
      await expect(rowValue(page, 'contact', text('profile.field.email'))).toContainText(
        text('profile.help.email'),
      );
      // The edit form: the hint under the name.
      await page.goto(`${prefix}/profile?edit=personal`);
      await expect(page.locator('form').getByText(text('profile.hint.name'))).toBeVisible();
      if (lang === 'en') {
        expect(texts.map(en)).toEqual([
          'As in your Madhyamik certificate',
          'For SMS alerts',
          'For e-mail alerts',
        ]);
      } else {
        for (const key of texts) expect(bn(key), key).toMatch(BENGALI_LETTER);
      }
    }
  });

  test('TC-R1-61-107 the full flow and a reload', async ({ page, world }) => {
    test.setTimeout(90_000);
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);

    // OLD: personal and education wait for a value (rule D5), so they do not count.
    await page.goto('/profile');
    await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('3 of 5 sections complete');
    await page
      .locator('#personal')
      .getByRole('link', { name: 'Edit personal details', exact: true })
      .click();
    const husbandName = 'রাহুল দাস';
    await page.getByLabel('Marital status').selectOption({ label: 'Married' });
    await page.getByLabel("Husband's name in full").fill(husbandName);
    await page.locator('#religion').selectOption({ label: 'Others' });
    await page.getByLabel('Religion (other)').fill('Sarna');
    await save(page).click();
    await expect(page.getByRole('status')).toHaveText('Personal details saved.');

    await page
      .locator('#education')
      .getByRole('link', { name: 'Edit education', exact: true })
      .click();
    const first = page.getByRole('group', { name: 'Qualification 1' });
    const second = page.getByRole('group', { name: 'Qualification 2' });
    await first.getByLabel('Percentage of marks').fill('78.25');
    await second.getByLabel('Grade').fill('A+');
    await save(page).click();
    await expect(page.getByRole('status')).toHaveText('Education saved.');

    await page.reload();
    await page.goto('/profile');
    await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('5 of 5 sections complete');
    await expect(rowValue(page, 'personal', 'Marital status')).toHaveText('Married');
    const husband = rowValue(page, 'personal', "Husband's name in full");
    await expect(husband).toHaveText(husbandName.normalize('NFC'));
    expect(codePoints((await husband.textContent()) ?? '')).toEqual(
      codePoints(husbandName.normalize('NFC')),
    );
    await expect(rowValue(page, 'personal', 'Religion')).toHaveText('Others (Sarna)');
    await expect(rowValue(page, 'personal', 'Community')).toHaveText('Not given');
    await expect(rowValue(page, 'education', 'Madhyamik')).toContainText('78.25%');
    await expect(rowValue(page, 'education', 'Higher Secondary')).toContainText('A+');
    // No notice of rule D5 and no pending section.
    await expect(page.getByText(en('profile.pending.personal'))).toHaveCount(0);
    await expect(page.getByText(en('profile.pending.education'))).toHaveCount(0);
    const view = await page.request.get('/candidate/v1/profile');
    expect(view.status()).toBe(200);
    expect(await view.json()).toMatchObject({
      pendingSections: [],
      completeSections: ['personal', 'contact', 'address', 'education', 'languages'],
    });
    expect(await world.profileRow(account.id)).toMatchObject({
      marital_status: 'married',
      husband_name: husbandName.normalize('NFC'),
      religion: 'other',
      religion_other: 'Sarna',
      community: null,
    });
  });
});
