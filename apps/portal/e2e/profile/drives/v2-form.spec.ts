// The application form of version 2 of the drives in the browser (R1-61): the MSP area and
// discipline of the service step, the exempted category, the government and criminal fields with
// their help texts, the SI form, and a draft that started on version 1 (TC-R1-61-113 to -115, -120).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_DRIVES_ROOT } from '@prb/drive-config';
import type { Locator, Page } from '@playwright/test';
import { V1280 } from '../../helpers';
import { W } from './layout-world';
import { DBW, P1, T1, expect, test } from './apply-world';
import { SI, V2_PERSONAL, startV2 } from './submit-world';

const NCO_LABEL = 'Do you belong to the exempted category?';
const MSP_LABEL = 'Are you a Meritorious Sports Person?';
const NCO_NO_LABEL = 'Registration and NCO no. issued by the labour department, Govt. of W.B.';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function group(page: Page, name: string): Locator {
  return main(page).getByRole('group', { name, exact: true });
}

function heading(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

// The names of the controls of the form, in the order of the page, each name once.
async function controlNames(page: Page): Promise<string[]> {
  return main(page)
    .locator('form')
    .evaluate((form) => {
      const names: string[] = [];
      for (const control of Array.from(form.querySelectorAll('input, select'))) {
        const name = control.getAttribute('name') ?? control.id;
        if (!names.includes(name)) names.push(name);
      }
      return names;
    });
}

interface FileField {
  id: string;
  help?: { en: string; bn: string };
}

// A field of the committed v2 file of a drive.
function fieldOf(code: string, id: string): FileField | undefined {
  const text = readFileSync(join(DEFAULT_DRIVES_ROOT, code, 'v2.json'), 'utf8');
  const file = JSON.parse(text) as { rules: { form: { fields: FileField[] } } };
  return file.rules.form.fields.find((field) => field.id === id);
}

function helpOf(code: string, id: string): string {
  const help = fieldOf(code, id)?.help?.en;
  if (help === undefined) throw new Error(`${code} ${id} has no help`);
  return help;
}

// The help text is visible and a control (or group) of the page names it in aria-describedby.
async function expectHelp(page: Page, text: string): Promise<void> {
  const hint = main(page).getByText(text, { exact: true });
  await expect(hint).toBeVisible();
  const id = await hint.getAttribute('id');
  expect(id, text).not.toBeNull();
  await expect(
    main(page)
      .locator(`[aria-describedby~="${id ?? ''}"]`)
      .first(),
    text,
  ).toBeAttached();
}

async function fillDate(page: Page, id: string, day: string, month: string, year: string) {
  await main(page).locator(`[id="${id}-day"]`).fill(day);
  await main(page).locator(`[id="${id}-month"]`).fill(month);
  await main(page).locator(`[id="${id}-year"]`).fill(year);
}

/** Home Guard 3/0/0, the exempted answer, and MSP Yes with the 2 dates. */
async function fillServiceMsp(page: Page, exempted: 'Yes' | 'No'): Promise<void> {
  await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
  await main(page).getByRole('textbox', { name: 'Service: years', exact: true }).fill('3');
  await main(page).getByRole('textbox', { name: 'Service: months', exact: true }).fill('0');
  await main(page).getByRole('textbox', { name: 'Service: days', exact: true }).fill('0');
  await group(page, NCO_LABEL).getByRole('radio', { name: exempted }).check();
  await group(page, MSP_LABEL).getByRole('radio', { name: 'Yes' }).check();
  // TC-R1-61-66: the 2 dates of v2 name the game or event (legacy item 14c).
  await expect(group(page, 'Represented in the game or event: from date')).toBeVisible();
  await expect(group(page, 'Represented in the game or event: to date')).toBeVisible();
  await fillDate(page, 'msp_from', '01', '06', '2021');
  await fillDate(page, 'msp_to', '01', '06', '2023');
}

test.describe('the v2 form', () => {
  test.beforeEach(async ({ drives, page }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-61-113 MSP area and discipline in the service step', async ({
    page,
    drives,
    apply,
  }) => {
    test.setTimeout(120_000);
    await startV2(page, drives, apply, P1);
    expect((await apply.save(page, 'personal', 1, V2_PERSONAL)).status()).toBe(200);
    await page.goto(W);
    await expect(heading(page, 'Service')).toBeVisible();

    await fillServiceMsp(page, 'No');
    // The 2 fields come after msp_to in the order of the page, with their options.
    const names = await controlNames(page);
    expect(names.indexOf('msp_area')).toBe(names.indexOf('msp_to-year') + 1);
    expect(names.indexOf('msp_discipline')).toBe(names.indexOf('msp_area') + 1);
    await expect(group(page, 'MSP area').getByRole('radio')).toHaveCount(4);
    await expect(
      main(page).locator('select#msp_discipline option[value]:not([value=""])'),
    ).toHaveCount(19);

    // Save with no area: the errors of the 2 fields, no request.
    const puts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PUT') puts.push(request.url());
    });
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    const summary = main(page).locator('.rb-errsum');
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveCount(2);
    await expect(summary.locator('a[href="#msp_area"]')).toBeVisible();
    await expect(summary.locator('a[href="#msp_discipline"]')).toBeVisible();
    await expect(main(page).locator('[id="msp_area"]')).toHaveAttribute('aria-invalid', 'true');
    await expect(main(page).locator('#msp_discipline')).toHaveAttribute('aria-invalid', 'true');
    expect(puts).toStrictEqual([]);

    // The next save is 200.
    await group(page, 'MSP area')
      .getByRole('radio', { name: 'National competition', exact: true })
      .check();
    await main(page).locator('#msp_discipline').selectOption({ label: 'Kabaddi' });
    const saved = page.waitForResponse(
      (response) => response.request().method() === 'PUT' && response.url().includes('/sections/'),
    );
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    expect((await saved).status()).toBe(200);
    await expect(heading(page, 'Education')).toBeVisible();
    const row = (await apply.draftRows(DBW))[0];
    expect(row?.field_values).toMatchObject({ msp_area: 'national', msp_discipline: 'kabaddi' });

    // MSP No: the 2 fields are not in the page and not in the body.
    await page.goto(`${W}?section=service`);
    await expect(heading(page, 'Service')).toBeVisible();
    await group(page, MSP_LABEL).getByRole('radio', { name: 'No' }).check();
    await expect(main(page).locator('[name="msp_area"]')).toHaveCount(0);
    await expect(main(page).locator('[name="msp_discipline"]')).toHaveCount(0);
    const request = page.waitForRequest((item) => item.method() === 'PUT');
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    const body = (await request).postDataJSON() as { values: Record<string, unknown> };
    expect(Object.keys(body.values)).not.toContain('msp_area');
    expect(Object.keys(body.values)).not.toContain('msp_discipline');
    expect(body.values).toMatchObject({ msp: false });
  });

  test('TC-R1-61-114 exempted, government and criminal fields; help texts', async ({
    page,
    drives,
    apply,
  }) => {
    test.setTimeout(120_000);
    await startV2(page, drives, apply, P1);
    await page.goto(W);
    await expect(heading(page, 'Personal details')).toBeVisible();

    // The help texts of the personal step.
    await expectHelp(page, helpOf(DBW, 'gender'));
    await expectHelp(page, helpOf(DBW, 'category'));
    // govt_employed Yes shows the organisation field after it; criminal_case has Yes and No.
    await group(page, 'Employed in a government organisation')
      .getByRole('radio', { name: 'Yes' })
      .check();
    const names = await controlNames(page);
    expect(names.indexOf('govt_organisation')).toBe(names.indexOf('govt_employed') + 1);
    await expect(
      main(page).getByRole('textbox', { name: 'Name of the organisation' }),
    ).toBeVisible();
    const criminal = group(page, 'Criminal investigation involving moral turpitude');
    await expect(criminal.getByRole('radio', { name: 'Yes' })).toBeVisible();
    await expect(criminal.getByRole('radio', { name: 'No' })).toBeVisible();

    // The service step: the label and the help text of nco, then the registration field.
    expect((await apply.save(page, 'personal', 1, V2_PERSONAL)).status()).toBe(200);
    await page.goto(W);
    await expect(heading(page, 'Service')).toBeVisible();
    await expect(group(page, NCO_LABEL)).toBeVisible();
    await expectHelp(page, helpOf(DBW, 'nco'));
    await group(page, NCO_LABEL).getByRole('radio', { name: 'Yes' }).check();
    const label = main(page).locator('label[for="nco_registration_no"]');
    await expect(label).toContainText(NCO_NO_LABEL);
    // The required mark "*" follows the label text.
    await expect(label.locator('.rb-req')).toHaveText('*');
    const service = await controlNames(page);
    expect(service.indexOf('nco_registration_no')).toBe(service.indexOf('nco') + 1);
  });

  test('TC-R1-61-115 the SI form of v2', async ({ page, drives, apply }) => {
    test.setTimeout(120_000);
    await startV2(page, drives, apply, P1, SI);
    const sections: [string, string, Record<string, unknown>][] = [
      ['personal', 'Personal details', V2_PERSONAL],
      ['department', 'Department', { departmental: false }],
      ['post', 'Post', { post_option: 'UB', paper_language: 'BN' }],
      ['education', 'Education', { class_x_year: 2011, hs_year: 2013, graduation_year: 2016 }],
    ];
    for (const [index, [section, , values]] of sections.entries()) {
      expect((await apply.save(page, section, index + 1, values, SI)).status()).toBe(200);
    }
    const all: string[] = [];
    for (const [section] of sections) {
      await page.goto(`/drives/${SI}/apply?section=${section}`);
      await expect(main(page).locator('form')).toBeVisible();
      const names = await controlNames(page);
      all.push(...names);
      if (section === 'personal') {
        expect(names).toContain('govt_employed');
        expect(names).toContain('criminal_case');
        await main(page).locator('input[name="govt_employed"][value="true"]').check();
        const shown = await controlNames(page);
        expect(shown.indexOf('govt_organisation')).toBe(shown.indexOf('govt_employed') + 1);
      }
      if (section === 'post') await expectHelp(page, helpOf(SI, 'paper_language'));
    }
    for (const name of all) expect(name).not.toMatch(/^(msp|nco)/);
  });

  test('TC-R1-61-120 a version-1 draft keeps the version-1 form', async ({
    page,
    drives,
    apply,
  }) => {
    test.setTimeout(120_000);
    // The draft starts on version 1; then version 2 is published.
    await drives.cand(page, P1);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    await drives.publishV2(DBW);
    await page.goto(`${W}?section=service`);
    await expect(heading(page, 'Service')).toBeVisible();
    await group(page, 'Non-commissioned officer').getByRole('radio', { name: 'No' }).check();
    await group(page, 'Military service').getByRole('radio', { name: 'Yes' }).check();
    await expect(group(page, 'Military service from')).toBeVisible();
    await expect(group(page, 'Military service to')).toBeVisible();
    await expect(main(page).locator('[name="msp_area"]')).toHaveCount(0);
    await expect(main(page).locator('[name="msp_discipline"]')).toHaveCount(0);
    await expect(main(page).getByText('MSP area')).toHaveCount(0);
    await expect(main(page).getByText('MSP discipline')).toHaveCount(0);
    await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
    await main(page).getByRole('textbox', { name: 'Service: years', exact: true }).fill('3');
    await main(page).getByRole('textbox', { name: 'Service: months', exact: true }).fill('0');
    await main(page).getByRole('textbox', { name: 'Service: days', exact: true }).fill('0');
    await fillDate(page, 'msp_from', '01', '06', '2021');
    await fillDate(page, 'msp_to', '01', '06', '2023');
    const saved = page.waitForResponse(
      (response) => response.request().method() === 'PUT' && response.url().includes('/sections/'),
    );
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    expect((await saved).status()).toBe(200);
  });
});
