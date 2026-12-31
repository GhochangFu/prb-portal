// The form of a section of the application in the browser (R1-14): the keyboard, the errors of the
// check in the browser, the fields that depend on an answer, the return to the first step that is
// not complete, 2 tabs on 1 draft, and no pre-selected answer.
import type { Locator, Page, Request } from '@playwright/test';
import { ORIGIN } from '../world';
import { type Apply, DBW, P1, P6, SVC_H, T1, expect, test } from './apply-world';
import type { Drives } from './drives-world';

const PAGE = '/drives/wbp_cons_2024/apply';
const SAVED = 'Draft saved at 12:00 pm';
const CHANGED = 'Your application changed in another window. We loaded the latest answers.';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function group(page: Page, name: string): Locator {
  return main(page).getByRole('group', { name, exact: true });
}

function textbox(page: Page, name: string): Locator {
  return main(page).getByRole('textbox', { name, exact: true });
}

function heading(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

// The live region of the page: 1 element that stays across the sections (item gate).
function live(page: Page): Locator {
  return main(page).locator('#rb-apply-live');
}

function steps(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Application steps', exact: true });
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

// The PUT requests of the draft that leave the page.
function puts(page: Page): Request[] {
  const list: Request[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT') list.push(request);
  });
  return list;
}

// A draft with the section "Personal details" saved (version 2); the page opens on "Service".
async function onService(page: Page, drives: Drives, apply: Apply): Promise<void> {
  await drives.cand(page, P1);
  expect((await apply.draft(page)).status()).toBe(201);
  expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
  await page.goto(PAGE);
  await expect(heading(page, 'Service')).toBeVisible();
}

async function fillHomeGuard(page: Page): Promise<void> {
  await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
  await textbox(page, 'Service: years').fill('3');
  await textbox(page, 'Service: months').fill('0');
  await textbox(page, 'Service: days').fill('0');
  await group(page, 'Non-commissioned officer').getByRole('radio', { name: 'No' }).check();
  await group(page, 'Military service').getByRole('radio', { name: 'No' }).check();
}

test.describe('the form of a section', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-14-56 2 sections saved with the keyboard only', async ({ page, drives, apply }) => {
    test.setTimeout(90_000);
    const keyboard = page.keyboard;

    // Tab until the focus is on the element of the selector. After each key the focus is not on
    // body and has the outline of 3 px.
    async function tabTo(selector: string): Promise<void> {
      for (let index = 0; index < 60; index += 1) {
        await keyboard.press('Tab');
        const focus = await page.evaluate((sel) => {
          const active = document.activeElement;
          if (active === null || active === document.body) return null;
          return {
            matches: active.matches(sel),
            outline: getComputedStyle(active).outlineWidth,
            name: `${active.tagName.toLowerCase()}#${active.id}`,
          };
        }, selector);
        expect(focus, `the focus after Tab ${String(index + 1)} to ${selector}`).not.toBeNull();
        expect(focus?.outline, focus?.name).toBe('3px');
        if (focus?.matches === true) return;
      }
      throw new Error(`the focus did not reach ${selector}`);
    }

    await drives.cand(page, P1);
    expect((await apply.draft(page)).status()).toBe(201);
    await page.goto(PAGE);
    await expect(heading(page, 'Personal details')).toBeVisible();
    await tabTo('main form button[type="submit"]');
    await keyboard.press('Enter');

    await expect(heading(page, 'Service')).toBeVisible();
    await expect(page).toHaveURL(`${ORIGIN}${PAGE}?section=service`);
    // The focus is on the heading of the new section, and the head of the step card says the save
    // (layout A, W4).
    await expect(heading(page, 'Service')).toBeFocused();
    await expect(main(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    // No radio is selected: the first arrow selects "Ex-serviceman", the second "Home Guard".
    await tabTo('#service_group');
    await keyboard.press('ArrowDown');
    await keyboard.press('ArrowDown');
    await expect(
      group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }),
    ).toBeChecked();
    for (const [id, value] of [
      ['service_years', '3'],
      ['service_months', '0'],
      ['service_days', '0'],
    ] as const) {
      await tabTo(`#${id}`);
      await keyboard.type(value);
    }
    for (const name of ['Non-commissioned officer', 'Military service']) {
      // The first radio is "Yes"; the arrow selects "No".
      const first = group(page, name).getByRole('radio', { name: 'Yes' });
      await tabTo(`#${(await first.getAttribute('id')) ?? ''}`);
      await keyboard.press('ArrowDown');
      await expect(group(page, name).getByRole('radio', { name: 'No' })).toBeChecked();
    }
    await tabTo('main form button[type="submit"]');
    await keyboard.press('Enter');

    await expect(heading(page, 'Education')).toBeVisible();
    await expect(heading(page, 'Education')).toBeFocused();
    await expect(main(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    await expect(steps(page).locator('.rb-hstep-state').nth(0)).toHaveText('Completed');
    await expect(steps(page).locator('.rb-hstep-state').nth(1)).toHaveText('Completed');
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(3);
    expect((row?.field_values as Record<string, unknown>).service_group).toBe('H');
  });

  test('TC-R1-14-56 (gate) 1 live region across the sections; the focus goes to the heading after each save', async ({
    page,
    drives,
    apply,
  }) => {
    await onService(page, drives, apply);
    const region = live(page);
    await expect(region).toHaveCount(1);
    await expect(region).toHaveAttribute('role', 'status');
    await expect(region).toHaveAttribute('aria-live', 'polite');
    await expect(region).toHaveText('');
    // A mark on the element: the same element after each save (it is not made again).
    await region.evaluate((node) => {
      node.setAttribute('data-test-mark', 'kept');
    });

    // A save that goes to the next section.
    await fillHomeGuard(page);
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(heading(page, 'Education')).toBeFocused();
    // Layout A (W4): the saved text is in the head of the step card, not in the live region.
    await expect(region).toHaveText('');
    await expect(main(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    await expect(region).toHaveAttribute('data-test-mark', 'kept');

    // The save of the last section: the page goes to the upload step (R1-15).
    await group(page, 'Higher Secondary passed').getByRole('radio', { name: 'Yes' }).check();
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(steps(page).locator('.rb-hstep-state').nth(2)).toHaveText('Completed');
    await expect(heading(page, 'Photo, signature and documents')).toBeFocused();
    // R1-60 (P21): the upload step has a step card too; the saved text is in its head.
    await expect(region).toHaveText('');
    await expect(main(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    await expect(region).toHaveAttribute('data-test-mark', 'kept');
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(4);
  });

  test('TC-R1-158-02 an answer that breaks a rule is saved, and the page stops until it is changed', async ({
    page,
    drives,
    apply,
  }) => {
    await onService(page, drives, apply);
    // The rule msp_from_min of wbp_cons_2024: the date is on or after 1 January 2021.
    await group(page, 'Service group').getByRole('radio', { name: 'None' }).check();
    await group(page, 'Non-commissioned officer').getByRole('radio', { name: 'No' }).check();
    await group(page, 'Military service').getByRole('radio', { name: 'Yes' }).check();
    for (const [id, value] of [
      ['msp_from-day', '01'],
      ['msp_from-month', '06'],
      ['msp_from-year', '2020'],
      ['msp_to-day', '01'],
      ['msp_to-month', '06'],
      ['msp_to-year', '2023'],
    ] as const) {
      await main(page).locator(`[id="${id}"]`).fill(value);
    }
    const save = main(page).getByRole('button', { name: 'Save and continue' });
    await save.click();
    const summary = main(page).locator('.rb-errsum');
    await expect(summary).toContainText('You cannot continue with this answer.');
    await expect(heading(page, 'Service')).toBeVisible();
    await expect(main(page).locator('[id="msp_from-error"]')).toBeVisible();
    await expect.poll(async () => (await apply.draftRows(DBW))[0]?.version).toBe(3);

    // A new answer: the same page saves again and goes on.
    await main(page).locator('[id="msp_from-year"]').fill('2021');
    await save.click();
    await expect(heading(page, 'Education')).toBeVisible();
    await expect(page).toHaveURL(`${ORIGIN}${PAGE}?section=education`);
    expect((await apply.draftRows(DBW))[0]?.version).toBe(4);
  });

  test('TC-R1-14-57 the errors of the check in the browser, with no request', async ({
    page,
    drives,
    apply,
  }) => {
    await onService(page, drives, apply);
    const sent = puts(page);
    await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
    await textbox(page, 'Service: years').fill('41');
    await page.waitForTimeout(2000);
    await expect(main(page).locator('.rb-errsum')).toHaveCount(0);
    await expect(main(page).locator('.rb-error-msg')).toHaveCount(0);
    await expect(main(page).locator('[aria-invalid="true"]')).toHaveCount(0);

    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    const summary = main(page).locator('.rb-errsum');
    await expect(summary).toBeFocused();
    const messages = [
      'Enter a number from 0 to 40 for "Service: years".',
      'Enter "Service: months".',
      'Enter "Service: days".',
      'Select an answer for "Non-commissioned officer".',
      'Select an answer for "Military service".',
    ];
    const links = summary.getByRole('link');
    await expect(links).toHaveText(messages);
    const ids = ['service_years', 'service_months', 'service_days', 'nco', 'msp'];
    for (const [index, id] of ids.entries()) {
      await expect(links.nth(index)).toHaveAttribute('href', `#${id}`);
      const control = main(page).locator(`[id="${id}"]`);
      await expect(control, id).toHaveAttribute('aria-invalid', 'true');
      // A number field has the id of its message; a yes/no field is a fieldset that has it.
      const describer =
        (await control.getAttribute('type')) === 'radio'
          ? main(page).locator('fieldset', { has: page.locator(`[id="${id}"]`) })
          : control;
      await expect(describer, id).toHaveAttribute(
        'aria-describedby',
        new RegExp(`\\b${id}-error\\b`),
      );
      await expect(main(page).locator(`[id="${id}-error"]`), id).toHaveText(messages[index] ?? '');
    }
    await expect(page).toHaveTitle(/^Error: /);
    expect(sent).toStrictEqual([]);
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(2);
    expect(row?.field_values).not.toHaveProperty('service_group');
  });

  test('TC-R1-14-58 the fields that depend on an answer show and hide', async ({
    page,
    drives,
    apply,
  }) => {
    await onService(page, drives, apply);
    expect(await controlNames(page)).toStrictEqual(['service_group', 'nco', 'msp']);
    await group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }).check();
    await expect(textbox(page, 'Service: years')).toBeVisible();
    expect(await controlNames(page)).toStrictEqual([
      'service_group',
      'service_years',
      'service_months',
      'service_days',
      'nco',
      'msp',
    ]);
    await group(page, 'Service group').getByRole('radio', { name: 'None' }).check();
    await expect(textbox(page, 'Service: years')).toHaveCount(0);
    expect(await controlNames(page)).toStrictEqual(['service_group', 'nco', 'msp']);
    await group(page, 'Military service').getByRole('radio', { name: 'Yes' }).check();
    await expect(group(page, 'Military service from')).toBeVisible();
    expect(await controlNames(page)).toStrictEqual([
      'service_group',
      'nco',
      'msp',
      'msp_from-day',
      'msp_from-month',
      'msp_from-year',
      'msp_to-day',
      'msp_to-month',
      'msp_to-year',
    ]);
    await group(page, 'Non-commissioned officer').getByRole('radio', { name: 'No' }).check();
    for (const [id, value] of [
      ['msp_from-day', '01'],
      ['msp_from-month', '06'],
      ['msp_from-year', '2021'],
      ['msp_to-day', '01'],
      ['msp_to-month', '06'],
      ['msp_to-year', '2023'],
    ] as const) {
      await main(page).locator(`[id="${id}"]`).fill(value);
    }
    const request = page.waitForRequest((item) => item.method() === 'PUT');
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    const body = (await request).postDataJSON() as { version: number; values: object };
    expect(body).toStrictEqual({
      version: 2,
      values: {
        service_group: 'N',
        nco: false,
        msp: true,
        msp_from: '2021-06-01',
        msp_to: '2023-06-01',
      },
    });
    await expect(heading(page, 'Education')).toBeVisible();
  });

  test('TC-R1-14-60 a candidate who comes back opens the first step that is not complete', async ({
    page,
    world,
    drives,
    apply,
  }) => {
    const input = await drives.cand(page, P1);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    expect((await apply.save(page, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
    // Log out (the session cookie goes) and log in.
    await page.context().clearCookies();
    await world.logIn(page, input);
    await page.goto(PAGE);
    await expect(heading(page, 'Education')).toBeVisible();
    await expect(steps(page).locator('.rb-hstep-state').nth(0)).toHaveText('Completed');
    await expect(steps(page).locator('.rb-hstep-state').nth(1)).toHaveText('Completed');
    await steps(page).getByRole('link', { name: 'Service' }).click();
    await expect(page).toHaveURL(`${ORIGIN}${PAGE}?section=service`);
    await expect(heading(page, 'Service')).toBeVisible();
    await expect(
      group(page, 'Service group').getByRole('radio', { name: 'Home Guard' }),
    ).toBeChecked();
    await expect(textbox(page, 'Service: years')).toHaveValue('3');
    await expect(textbox(page, 'Service: months')).toHaveValue('0');
    await expect(textbox(page, 'Service: days')).toHaveValue('0');
    await expect(
      group(page, 'Non-commissioned officer').getByRole('radio', { name: 'No' }),
    ).toBeChecked();
    await expect(group(page, 'Military service').getByRole('radio', { name: 'No' })).toBeChecked();
  });

  test('TC-R1-14-65 2 tabs: the second save shows the change and the latest answers', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P1);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    const tabB = await page.context().newPage();
    for (const tab of [page, tabB]) {
      await tab.goto(`${PAGE}?section=service`);
      await expect(heading(tab, 'Service')).toBeVisible();
    }

    await fillHomeGuard(page);
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    await expect(main(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);

    await group(tabB, 'Service group').getByRole('radio', { name: 'None' }).check();
    await group(tabB, 'Non-commissioned officer').getByRole('radio', { name: 'Yes' }).check();
    await group(tabB, 'Military service').getByRole('radio', { name: 'No' }).check();
    await main(tabB).getByRole('button', { name: 'Save and continue' }).click();
    await expect(main(tabB).locator('.rb-notice').getByText(CHANGED)).toBeVisible();
    await expect(heading(tabB, 'Service')).toBeVisible();
    await expect(heading(tabB, 'Service')).toBeFocused();
    await expect(live(tabB)).toHaveText(CHANGED);
    await expect(
      group(tabB, 'Service group').getByRole('radio', { name: 'Home Guard' }),
    ).toBeChecked();
    await expect(textbox(tabB, 'Service: years')).toHaveValue('3');
    await expect(textbox(tabB, 'Service: months')).toHaveValue('0');
    await expect(textbox(tabB, 'Service: days')).toHaveValue('0');
    await expect(
      group(tabB, 'Non-commissioned officer').getByRole('radio', { name: 'No' }),
    ).toBeChecked();
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(3);
    expect((row?.field_values as Record<string, unknown>).service_group).toBe('H');
    await tabB.close();
  });

  test('TC-R1-14-66 no answer is selected before the candidate selects it', async ({
    page,
    drives,
    apply,
  }) => {
    await drives.cand(page, P6);
    expect((await apply.draft(page)).status()).toBe(201);
    await page.goto(PAGE);
    await expect(heading(page, 'Personal details')).toBeVisible();
    const declaration = group(page, 'Transgender declaration');
    await expect(declaration.getByRole('radio')).toHaveCount(2);
    await expect(declaration.getByRole('radio', { name: 'Yes' })).not.toBeChecked();
    await expect(declaration.getByRole('radio', { name: 'No' })).not.toBeChecked();
    await main(page).getByRole('button', { name: 'Save and continue' }).click();
    const message = 'Select an answer for "Transgender declaration".';
    await expect(main(page).locator('.rb-errsum').getByRole('link')).toHaveText([message]);
    await expect(declaration.locator('.rb-error-msg')).toHaveText(message);

    // Layout A (OQ1, owner answer of 2026-12-15): a step that is completed or in progress is a
    // link; Service is not started, so it has no link: open it by its URL.
    await page.goto(`${PAGE}?section=service`);
    await expect(heading(page, 'Service')).toBeVisible();
    for (const name of ['Service group', 'Non-commissioned officer', 'Military service']) {
      const radios = group(page, name).getByRole('radio');
      expect(await radios.count(), name).toBeGreaterThan(1);
      for (const radio of await radios.all()) await expect(radio, name).not.toBeChecked();
    }
  });
});
