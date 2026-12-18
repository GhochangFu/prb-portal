// The behaviour of the profile forms that the layout must not change (R1-78): rule D5 of R1-61 in
// the section save (TC-R1-78-28 to -30), the husband's name and the religion text (TC-R1-78-32,
// -33), 2 tabs and a double click (TC-R1-78-35, -36), the audit row and the body of each save
// (TC-R1-78-37), no session and another candidate (TC-R1-78-38) and the log-in (TC-R1-78-39). The
// selectors do not depend on the layout of the forms. The test data is synthetic.
import { t, type Lang } from '@prb/ui';
import type { APIRequestContext, Locator, Page, PlaywrightWorkerArgs } from '@playwright/test';
import accountBn from '../../../i18n/account.bn.json' with { type: 'json' };
import accountEn from '../../../i18n/account.en.json' with { type: 'json' };
import { V1280 } from '../../helpers';
import { expect, test } from '../fixtures';
import { rowValue } from '../page-helpers';
import { A1, A2, AA1, AA2, LANG1, ORIGIN, type World } from '../world';
import {
  FORMS,
  auditCount,
  cutTexts,
  fullA1,
  langPath,
  loaded,
  oldA1,
  recordPuts,
} from './world-a';

const PERSONAL_PUT = '/candidate/v1/profile/personal';
const ADDRESS_PUT = '/candidate/v1/profile/address';
const EDUCATION_PUT = '/candidate/v1/profile/education';
const LANGUAGES_PUT = '/candidate/v1/profile/languages';

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
}

function saveButton(page: Page, lang: Lang = 'en'): Locator {
  return page.locator('main').getByRole('button', { name: t(lang, 'profile.save'), exact: true });
}

function isPut(path: string): (r: { method(): string; url(): string }) => boolean {
  return (r) => r.method() === 'PUT' && new URL(r.url()).pathname === path;
}

/** Clicks Save and returns the status of the PUT to the path. */
async function saveAndWait(page: Page, path: string, control = saveButton(page)): Promise<number> {
  const answer = page.waitForResponse((r) => isPut(path)(r.request()));
  await control.click();
  return (await answer).status();
}

function nepali(page: Page, lang: Lang = 'en'): Locator {
  return page
    .getByRole('group', { name: t(lang, 'profile.language.nepali') })
    .getByLabel(t(lang, 'profile.ability.read_write_speak'), { exact: true });
}

/** FULL for A1 (fullA1 of world-a) through a request context of its own: the browser has no cookie. */
async function seedFullApart(
  playwright: PlaywrightWorkerArgs['playwright'],
  world: World,
): Promise<string> {
  const account = await world.seedAccount(A1);
  await world.seedFull(account.id);
  const setup: APIRequestContext = await playwright.request.newContext({ baseURL: ORIGIN });
  await world.logIn({ request: setup }, A1);
  const api = world.api({ request: setup });
  expect((await api.put('languages', { version: 5, items: LANG1 })).status()).toBe(200);
  expect((await api.put('aadhaar', { version: 6, aadhaar: AA1 })).status()).toBe(200);
  await setup.dispose();
  return account.id;
}

test.describe('the behaviour of the profile forms in layout A', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(V1280);
  });

  test('TC-R1-78-28 D5: the section save refuses an empty marital status', async ({
    page,
    world,
  }) => {
    const account = await oldA1(page, world);
    const c0 = await auditCount(world, account.id, 'profile.personal_update');
    const puts = recordPuts(page);
    await open(page, '/profile?edit=personal');
    const status = page.locator('#maritalStatus');
    await expect(status).toHaveValue('');

    await saveButton(page).click();
    const message = t('en', 'profile.error.maritalStatus.required');
    expect(message).toBe('Select your marital status');
    await expect(page.locator('#maritalStatus-error')).toHaveText(message);
    await expect(
      page.locator('main').getByRole('alert').getByRole('link', { name: message, exact: true }),
    ).toHaveCount(1);
    expect(puts).toHaveLength(0);
    expect(await auditCount(world, account.id, 'profile.personal_update')).toBe(c0);

    await status.selectOption('unmarried');
    expect(await saveAndWait(page, PERSONAL_PUT)).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}/profile?saved=personal#personal`);
    await expect(page.getByText(t('en', 'profile.pending.personal'))).toHaveCount(0);
    await expect(page.getByText(t('en', 'profile.pending.education'))).toBeVisible();
    await expect.poll(() => auditCount(world, account.id, 'profile.personal_update')).toBe(c0 + 1);
    expect(puts).toHaveLength(1);
  });

  test('TC-R1-78-29 D5: a qualification needs marks or a grade', async ({ page, world }) => {
    test.setTimeout(90_000);
    await oldA1(page, world);
    const puts = recordPuts(page);
    await open(page, '/profile?edit=education');
    const marks0 = page.locator('#items-0-marks');
    const error0 = page.locator('#items-0-marks-error');

    // (a) No marks and no grade in both qualifications.
    await expect(marks0).toHaveValue('');
    await expect(page.locator('#items-0-grade')).toHaveValue('');
    await expect(page.locator('#items-1-marks')).toHaveValue('');
    await expect(page.locator('#items-1-grade')).toHaveValue('');
    await saveButton(page).click();
    const required = t('en', 'profile.error.marks.required');
    await expect(error0).toHaveText(required);
    await expect(page.locator('#items-1-marks-error')).toHaveText(required);
    expect(puts).toHaveLength(0);

    await page.locator('#items-1-grade').fill('A+');
    // (b), (d) out of range; (c) more than 2 decimals.
    for (const [value, key] of [
      ['100.01', 'profile.error.marks.marks_out_of_range'],
      ['-1', 'profile.error.marks.marks_out_of_range'],
      ['78.255', 'profile.error.marks.too_many_decimals'],
    ] as const) {
      await marks0.fill(value);
      await saveButton(page).click();
      await expect(error0, value).toHaveText(t('en', key));
      expect(puts, value).toHaveLength(0);
    }
    expect(t('en', 'profile.error.marks.marks_out_of_range')).toBe(
      'Enter the percentage of marks from 0 to 100',
    );
    expect(t('en', 'profile.error.marks.too_many_decimals')).toBe(
      'Enter the percentage of marks with 2 decimals or fewer',
    );

    // (e) 0 and (f) 100 are allowed.
    for (const value of ['0', '100']) {
      if (value === '100') await open(page, '/profile?edit=education');
      await marks0.fill(value);
      expect(await saveAndWait(page, EDUCATION_PUT), value).toBe(200);
      await expect(page).toHaveURL(`${ORIGIN}/profile?saved=education#education`);
      await expect(page.locator('#education')).toContainText(`Percentage of marks ${value}%`);
    }

    // (g) A grade of 10 characters and no marks.
    await open(page, '/profile?edit=education');
    await marks0.fill('');
    const grade0 = page.locator('#items-0-grade');
    expect(await grade0.evaluate((input: HTMLInputElement) => input.maxLength)).toBe(10);
    await grade0.fill('');
    await grade0.pressSequentially('ABCDEFGHIJK');
    await expect(grade0).toHaveValue('ABCDEFGHIJ');
    expect(await saveAndWait(page, EDUCATION_PUT)).toBe(200);
    await expect(page.locator('#education')).toContainText('Grade ABCDEFGHIJ');
    expect(puts).toHaveLength(3);
  });

  test('TC-R1-78-30 D5: the other sections still save', async ({ page, world }) => {
    await oldA1(page, world);
    const notices = async (): Promise<void> => {
      await expect(page.getByText(t('en', 'profile.pending.personal'))).toBeVisible();
      await expect(page.getByText(t('en', 'profile.pending.education'))).toBeVisible();
      await expect(page.locator('.rb-profile-meter')).toContainText('3 of 5 sections complete');
    };

    await open(page, '/profile?edit=address');
    await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
    await page.locator('#confirmPermanentStateCode').selectOption('IN-WB');
    await page.locator('#permanent-pinCode').fill('713304');
    expect(await saveAndWait(page, ADDRESS_PUT)).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}/profile?saved=address#address`);
    await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
    await notices();

    await open(page, '/profile?edit=languages');
    await nepali(page).check();
    expect(await saveAndWait(page, LANGUAGES_PUT)).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}/profile?saved=languages#languages`);
    await notices();
  });

  test('TC-R1-78-32 the husband name: shown when married, its errors', async ({ page, world }) => {
    test.setTimeout(120_000);
    await oldA1(page, world);
    const puts = recordPuts(page);
    const husband = page.locator('#husbandName');
    const error = page.locator('#husbandName-error');
    const label = t('en', 'profile.field.husbandName');
    const married = async (): Promise<void> => {
      await open(page, '/profile?edit=personal');
      await page.locator('#maritalStatus').selectOption('married');
      await expect(husband).toBeVisible();
    };

    await open(page, '/profile?edit=personal');
    await expect(husband).toHaveCount(0);
    await married();
    await expect(page.locator('label[for="husbandName"] .rb-req')).toHaveCount(0);
    expect(await husband.evaluate((input: HTMLInputElement) => input.maxLength)).toBe(45);

    // (a) A digit; (b) 2 scripts.
    for (const [value, key] of [
      ['Rahul D4s', 'profile.error.husbandName.name_invalid'],
      ['Rahul দাস', 'profile.error.husbandName.name_mixed_script'],
    ] as const) {
      await husband.fill(value);
      await saveButton(page).click();
      await expect(error, value).toHaveText(t('en', key));
      expect(puts, value).toHaveLength(0);
    }
    expect(t('en', 'profile.error.husbandName.name_invalid')).toBe(
      "Husband's name can have only letters, spaces, full stops, apostrophes and hyphens",
    );
    expect(t('en', 'profile.error.husbandName.name_mixed_script')).toBe(
      "Write your husband's name in English or in Bengali, not in both",
    );

    // (c) 46 characters: the field keeps 45.
    await husband.fill('');
    await husband.pressSequentially('A'.repeat(46));
    await expect(husband).toHaveValue('A'.repeat(45));

    // (d) Empty: saved.
    await husband.fill('');
    expect(await saveAndWait(page, PERSONAL_PUT)).toBe(200);
    await expect(page).toHaveURL(`${ORIGIN}/profile?saved=personal#personal`);

    // (e) 45 characters: saved, and the read view shows the whole name.
    await married();
    await husband.fill('A'.repeat(45));
    expect(await saveAndWait(page, PERSONAL_PUT)).toBe(200);
    const value = rowValue(page, 'personal', label);
    await expect(value).toHaveText('A'.repeat(45));
    expect(await cutTexts(page, '#personal dd')).toEqual([]);
    const edges = await value.evaluate((dd) => ({
      dd: dd.getBoundingClientRect().right,
      row: dd.closest('.rb-review-row')?.getBoundingClientRect().right ?? Number.NaN,
    }));
    expect(edges.dd).toBeLessThanOrEqual(edges.row + 0.5);

    // (f) A Bengali name.
    await married();
    await husband.fill('রাহুল দাস');
    expect(await saveAndWait(page, PERSONAL_PUT)).toBe(200);
    await expect(value).toHaveText('রাহুল দাস'.normalize('NFC'));

    // Unmarried: the field goes, the body has null, the read view has no row.
    await open(page, '/profile?edit=personal');
    await page.locator('#maritalStatus').selectOption('unmarried');
    await expect(husband).toHaveCount(0);
    expect(await saveAndWait(page, PERSONAL_PUT)).toBe(200);
    expect(puts.at(-1)?.body).toMatchObject({ husbandName: null });
    await expect(page.locator('#personal dt').getByText(label, { exact: true })).toHaveCount(0);
  });

  test('TC-R1-78-33 Religion (other): required with Others, 30 characters', async ({
    page,
    world,
  }) => {
    await fullA1(page, world);
    const puts = recordPuts(page);
    await open(page, '/profile?edit=personal');
    await page.locator('#religion').selectOption('other');
    const other = page.locator('#religionOther');
    await expect(other).toHaveValue('');
    await saveButton(page).click();
    await expect(page.locator('#religionOther-error')).toHaveText('Enter your religion');
    expect(puts).toHaveLength(0);

    expect(await other.evaluate((input: HTMLInputElement) => input.maxLength)).toBe(30);
    await other.pressSequentially('A'.repeat(31));
    await expect(other).toHaveValue('A'.repeat(30));
    expect(await saveAndWait(page, PERSONAL_PUT)).toBe(200);
    await expect(rowValue(page, 'personal', 'Religion')).toHaveText(`Others (${'A'.repeat(30)})`);
    expect(await cutTexts(page, '#personal dd')).toEqual([]);
  });

  test('TC-R1-78-35 2 tabs save at the same time', async ({ page, context, world }) => {
    const account = await fullA1(page, world);
    const v = Number((await world.profileRow(account.id))?.version);
    const c0 = await auditCount(world, account.id, 'profile.personal_update');
    const page2 = await context.newPage();
    await page2.setViewportSize(V1280);
    await open(page, '/profile?edit=personal');
    await open(page2, '/profile?edit=personal');
    const typed = ['MITA MONDAL DAS', 'MITALI MONDAL'];
    await page.locator('#motherName').fill(typed[0] ?? '');
    await page2.locator('#motherName').fill(typed[1] ?? '');

    await Promise.all([saveButton(page).click(), saveButton(page2).click()]);
    const savedUrl = `${ORIGIN}/profile?saved=personal#personal`;
    await expect
      .poll(() => [page.url(), page2.url()].filter((url) => url === savedUrl).length, {
        timeout: 15_000,
      })
      .toBe(1);
    const winner = page.url() === savedUrl ? 0 : 1;
    const other = winner === 0 ? page2 : page;
    const conflict = other.locator('main').getByRole('alert');
    await expect(conflict).toHaveCount(1);
    await expect(conflict).toHaveText(t('en', 'profile.conflict'));
    const order = await conflict.evaluate((alert) => {
      const area = document.querySelector('#personal');
      const field = document.querySelector('#fatherName');
      return {
        inside: area?.contains(alert) ?? false,
        before:
          field !== null &&
          (alert.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
      };
    });
    expect(order).toEqual({ inside: true, before: true });
    await expect(other.locator('#motherName')).toHaveValue(typed[1 - winner] ?? '');
    const text = (await other.locator('main').textContent()) ?? '';
    expect(text).not.toContain('409');
    expect(text).not.toContain('profile_changed');

    const row = await world.profileRow(account.id);
    expect(row?.mother_name).toBe(typed[winner]);
    expect(Number(row?.version)).toBe(v + 1);
    expect(await auditCount(world, account.id, 'profile.personal_update')).toBe(c0 + 1);
  });

  test('TC-R1-78-36 double click of Save', async ({ page, world }) => {
    const account = await fullA1(page, world);
    const c0 = await auditCount(world, account.id, 'profile.address_update');
    const puts = recordPuts(page);
    await open(page, '/profile?edit=address');
    await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
    await page.locator('#confirmPermanentStateCode').selectOption('IN-WB');
    await page.locator('#permanent-pinCode').fill('713304');
    await saveButton(page).dblclick();
    await expect(page).toHaveURL(`${ORIGIN}/profile?saved=address#address`);
    expect(puts.filter((put) => put.path === ADDRESS_PUT)).toHaveLength(1);
    expect(puts).toHaveLength(1);
    await expect.poll(() => auditCount(world, account.id, 'profile.address_update')).toBe(c0 + 1);
    await expect(page.getByText('Address saved.', { exact: true })).toHaveCount(1);
    await page.reload();
    await loaded(page);
    expect(puts).toHaveLength(1);
  });

  test('TC-R1-78-37 each section save keeps its audit row and its body', async ({
    page,
    world,
  }) => {
    test.setTimeout(180_000);
    const account = await fullA1(page, world);
    const puts = recordPuts(page);
    const steps: {
      query: string;
      action: string;
      change: () => Promise<void>;
      keys: string[];
    }[] = [
      {
        query: '?edit=personal',
        action: 'profile.personal_update',
        change: () => page.locator('#motherName').fill('রহিমা বিবি'),
        keys: [
          'category',
          'community',
          'fatherName',
          'gender',
          'husbandName',
          'maritalStatus',
          'motherName',
          'religion',
          'religionOther',
          'version',
        ],
      },
      {
        query: '?edit=address',
        action: 'profile.address_update',
        change: async () => {
          await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
          await page.locator('#confirmPermanentStateCode').selectOption('IN-WB');
          await page.locator('#permanent-pinCode').fill('713304');
        },
        keys: [
          'communication',
          'communicationSameAsPermanent',
          'confirmPermanentStateCode',
          'permanent',
          'version',
        ],
      },
      {
        query: '?edit=education',
        action: 'profile.education_update',
        change: () => page.locator('#items-1-grade').fill('B+'),
        keys: ['items', 'version'],
      },
      {
        query: '?edit=languages',
        action: 'profile.languages_update',
        change: () => nepali(page).check(),
        keys: ['items', 'version'],
      },
      {
        query: '?edit=aadhaar',
        action: 'profile.aadhaar_set',
        change: () => page.locator('#aadhaar').fill(AA2),
        keys: ['aadhaar', 'version'],
      },
      {
        query: '?edit=aadhaar&remove=1',
        action: 'profile.aadhaar_remove',
        change: () => Promise.resolve(),
        keys: ['aadhaar', 'version'],
      },
    ];
    expect(steps.map((step) => step.query)).toEqual(FORMS.map((form) => form.query));
    for (const [index, step] of steps.entries()) {
      const form = FORMS[index];
      const before = (await world.auditEvents(account.id)).length;
      await open(page, `/profile${step.query}`);
      await step.change();
      const primary = step.query.includes('remove=1')
        ? page.locator('main').getByRole('button', {
            name: t('en', 'profile.aadhaar.removeConfirm'),
            exact: true,
          })
        : saveButton(page);
      await primary.click();
      await expect(page, step.query).toHaveURL(
        `${ORIGIN}/profile?saved=${form?.saved ?? ''}#${form?.anchor ?? ''}`,
      );
      await expect
        .poll(async () => (await world.auditEvents(account.id)).slice(before).map((e) => e.action))
        .toEqual([step.action]);
      expect(puts, step.query).toHaveLength(index + 1);
      const body = (puts[index]?.body ?? {}) as Record<string, unknown>;
      expect(Object.keys(body).sort(), step.query).toEqual(step.keys);
      if (step.query === '?edit=education') {
        const items = body.items as Record<string, unknown>[];
        for (const item of items) {
          expect(Object.keys(item).sort()).toEqual([
            'board',
            'grade',
            'level',
            'marks',
            'rollNumber',
            'year',
          ]);
        }
      }
      if (step.query.includes('remove=1')) expect(body.aadhaar).toBeNull();
    }
    const chain = await world.checkChain();
    expect(chain.length).toBeGreaterThan(0);
    for (const result of chain) expect(result).toMatchObject({ status: 'ok', reason: null });
  });

  test('TC-R1-78-38 no session, another candidate, no cache', async ({
    page,
    browser,
    playwright,
    world,
  }) => {
    await seedFullApart(playwright, world);

    // (a) No session: the log-in page, and no profile value in the answer.
    const none = await playwright.request.newContext({ baseURL: ORIGIN });
    for (const [path, location] of [
      ['/profile', '/log-in?returnTo=%2Fprofile'],
      ['/profile?edit=personal', '/log-in?returnTo=%2Fprofile'],
      ['/profile?edit=aadhaar', '/log-in?returnTo=%2Fprofile'],
      ['/bn/profile', '/bn/log-in?returnTo=%2Fbn%2Fprofile'],
    ] as const) {
      const answer = await none.get(path, { maxRedirects: 0 });
      expect(answer.status(), path).toBeGreaterThanOrEqual(300);
      expect(answer.status(), path).toBeLessThan(400);
      expect(answer.headers().location, path).toBe(location);
      const body = await answer.text();
      for (const text of ['ANANYA', 'SUBRATA', '2346', 'ananya@example.test']) {
        expect(body, `${path} ${text}`).not.toContain(text);
      }
      expect(body, path).not.toMatch(/WBPRB\d{2}R\d{7}/);
    }
    await none.dispose();

    // (b) 2 candidates in 2 contexts: each page has only its own values.
    await world.seedAccount(A2);
    const first = await browser.newContext({ baseURL: ORIGIN, viewport: V1280 });
    const second = await browser.newContext({ baseURL: ORIGIN, viewport: V1280 });
    const page1 = await first.newPage();
    const page2 = await second.newPage();
    await world.logIn(page1, A1);
    await world.logIn(page2, A2);
    await open(page1, '/profile?edit=personal');
    await open(page2, '/profile?edit=personal');
    await expect(page1.locator('main')).toContainText('ANANYA MONDAL');
    await expect(page1.locator('#fatherName')).toHaveValue('SUBRATA MONDAL');
    expect(await page1.content()).not.toContain('RAHAMAN');
    await expect(page2.locator('main')).toContainText('SK. RAHAMAN');
    expect(await page2.content()).not.toContain('ANANYA');
    await first.close();
    await second.close();

    // (c) The answers of the page are never kept.
    await world.logIn(page, A1);
    for (const path of ['/profile', '/bn/profile?edit=address']) {
      const answer = await page.request.get(path);
      expect(answer.status(), path).toBe(200);
      expect(answer.headers()['cache-control'], path).toContain('no-store');
    }
  });

  test('TC-R1-78-39 log-in still goes to /profile', async ({ browser, playwright, world }) => {
    test.setTimeout(90_000);
    await seedFullApart(playwright, world);
    const texts = { en: accountEn, bn: accountBn } as const;
    for (const lang of ['en', 'bn'] as const) {
      const context = await browser.newContext({ baseURL: ORIGIN, viewport: V1280 });
      const page = await context.newPage();
      await open(page, langPath('/log-in', lang));
      const main = page.locator('main');
      await main
        .getByRole('textbox', { name: texts[lang]['account.field.login'], exact: true })
        .fill(A1.mobile);
      await main
        .getByRole('textbox', { name: texts[lang]['account.field.password'], exact: true })
        .fill(A1.password);
      const submit = main.getByRole('button', {
        name: texts[lang]['account.logIn.submit'],
        exact: true,
      });
      await expect(async () => {
        if (new URL(page.url()).pathname.endsWith('/log-in')) await submit.click();
        await expect(page).not.toHaveURL(/\/log-in/, { timeout: 2000 });
      }).toPass();
      await expect(page).toHaveURL(`${ORIGIN}${langPath('/profile', lang)}`);
      await expect(page.locator('.rb-profile-card')).toHaveCount(1);
      await expect(
        page.getByRole('navigation', { name: t(lang, 'profile.sectionsNav'), exact: true }),
      ).toHaveCount(1);
      const sections = page.locator('main section.rb-compact[id]');
      await expect(sections).toHaveCount(5);
      expect(await sections.evaluateAll((all) => all.map((element) => element.id))).toEqual([
        'personal',
        'contact',
        'address',
        'education',
        'languages',
      ]);
      await context.close();
    }
  });
});
