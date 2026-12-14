// The accessibility of the application form (R1-14, TC-R1-14-64): axe (WCAG 2.1 AA) with the
// errors of TC-R1-14-57 in English Light, Bengali, High contrast and Dark; the fieldsets, labels,
// required marks and number inputs; the reflow at 320 px; and the text size A+ with the zoom of
// 200 % (a viewport of half the width), with no text cut and the size of the targets; and the
// date fields of "Military service" = Yes (item gate).
import { findReflowProblems } from '@prb/ui/testing';
import type { Page } from '@playwright/test';
import { axeViolations, setDisplayCookies, V320, type ThemeName } from '../../helpers';
import { ORIGIN } from '../world';
import { DBW, P1, T1, expect, test } from './apply-world';

const PAGE = '/drives/wbp_cons_2024/apply?section=service';

// The Service section with the 5 errors of TC-R1-14-57.
async function serviceWithErrors(page: Page, path: string): Promise<void> {
  await page.goto(path);
  const main = page.getByRole('main');
  await main.locator('input[name="service_group"][value="H"]').check();
  await main.locator('[id="service_years"]').fill('41');
  await main.locator('form button[type="submit"]').click();
  await expect(main.locator('.rb-errsum')).toBeFocused();
  await expect(main.locator('.rb-errsum li')).toHaveCount(5);
}

// The labels of the configuration: the pick lists and the yes/no fields are fieldsets.
function serviceFields(): { id: string; type: string; label: string }[] {
  return [
    { id: 'service_group', type: 'pick_list', label: 'Service group' },
    { id: 'service_years', type: 'number', label: 'Service: years' },
    { id: 'service_months', type: 'number', label: 'Service: months' },
    { id: 'service_days', type: 'number', label: 'Service: days' },
    { id: 'nco', type: 'yes_no', label: 'Non-commissioned officer' },
    { id: 'msp', type: 'yes_no', label: 'Military service' },
  ];
}

test.describe('the accessibility of the application form', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  test('TC-R1-14-64 axe, the form controls, 320 px and 200 % with A+', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(120_000);
    await drives.cand(page, P1);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    await page.setViewportSize({ width: 1280, height: 900 });

    // (a) to (d): axe with the errors on the page.
    const runs: [string, ThemeName, string][] = [
      ['(a) English, Light', 'light', PAGE],
      ['(b) Bengali', 'light', `/bn${PAGE}`],
      ['(c) High contrast', 'contrast', PAGE],
      ['(d) Dark', 'dark', PAGE],
    ];
    for (const [name, theme, path] of runs) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      await serviceWithErrors(page, path);
      if (theme !== 'light') {
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      }
      expect.soft(await axeViolations(page), name).toStrictEqual([]);
    }

    // The controls of the form (English, Light, with the errors).
    await setDisplayCookies(context, { theme: 'light' }, ORIGIN);
    await serviceWithErrors(page, PAGE);
    const main = page.getByRole('main');
    for (const field of serviceFields()) {
      if (field.type === 'pick_list' || field.type === 'yes_no') {
        const fieldset = main.locator('fieldset', { has: page.locator(`[id="${field.id}"]`) });
        const legend = fieldset.locator('legend');
        await expect(legend, field.id).toHaveCount(1);
        const text = await legend.evaluate((node) =>
          Array.from(node.childNodes)
            .filter((child) => !(child instanceof Element && child.getAttribute('aria-hidden')))
            .map((child) => child.textContent)
            .join('')
            .trim(),
        );
        expect(text, field.id).toBe(field.label);
        await expect(legend.locator('.rb-req'), field.id).toHaveAttribute('aria-hidden', 'true');
        for (const radio of await fieldset.locator('input[type="radio"]').all()) {
          await expect(radio, field.id).toHaveAttribute('required', '');
        }
      } else {
        const input = main.locator(`[id="${field.id}"]`);
        await expect(input, field.id).toHaveAttribute('inputmode', 'numeric');
        await expect(input, field.id).toHaveAttribute('required', '');
        const label = main.locator(`label[for="${field.id}"]`);
        await expect(label, field.id).toBeVisible();
        await expect(label.locator('.rb-req'), field.id).toHaveAttribute('aria-hidden', 'true');
      }
    }
    // Each input of the form has a visible label (a radio is in its label).
    for (const input of await main.locator('form input').all()) {
      const id = (await input.getAttribute('id')) ?? '';
      const type = await input.getAttribute('type');
      const label =
        type === 'radio'
          ? main.locator('label', { has: page.locator(`[id="${id}"]`) })
          : main.locator(`label[for="${id}"]`);
      await expect(label, id).toBeVisible();
    }

    // (e) 320 px: no horizontal scroll; the button has the full width of the foot of the step card.
    await page.setViewportSize(V320);
    await serviceWithErrors(page, PAGE);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );
    expect.soft(await page.evaluate(findReflowProblems, 320), '320 px').toStrictEqual([]);
    const widths = await main.locator('form .rb-stepcard-foot').evaluate((foot) => {
      const style = getComputedStyle(foot);
      const inner =
        foot.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const button = foot.querySelector('button[type="submit"]');
      return { inner, button: button?.getBoundingClientRect().width ?? 0 };
    });
    expect(widths.button).toBeGreaterThanOrEqual(widths.inner - 1);

    // (f) A+ and the zoom of 200 %: 1280 x 900 CSS px at 200 % is 640 x 450.
    await setDisplayCookies(context, { theme: 'light', size: '120' }, ORIGIN);
    await page.setViewportSize({ width: 640, height: 450 });
    await serviceWithErrors(page, PAGE);
    await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
    expect.soft(await page.evaluate(findReflowProblems, 640), '200 %').toStrictEqual([]);
    const cut = await main
      .locator('h1, h2, label, legend, .rb-choice span, .rb-error-msg, .rb-errsum a, button')
      .evaluateAll((nodes) =>
        nodes
          .filter(
            (node) =>
              node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1,
          )
          .map((node) => node.textContent),
      );
    expect.soft(cut, 'text cut').toStrictEqual([]);
    // The target of a text input is the input, the target of a radio is its label (.rb-choice):
    // each is 48 x 48 CSS px or more.
    const targets = await main.locator('form').evaluate((form) =>
      Array.from(form.querySelectorAll('input')).map((input) => {
        const target = input.type === 'radio' ? (input.closest('label') ?? input) : input;
        const box = target.getBoundingClientRect();
        return { id: input.id, radio: input.type === 'radio', w: box.width, h: box.height };
      }),
    );
    const text = (item: { id: string; w: number; h: number }): string =>
      `${item.id}: ${String(Math.round(item.w))} x ${String(Math.round(item.h))}`;
    expect(targets.filter((item) => !item.radio).length).toBeGreaterThan(0);
    expect(targets.filter((item) => item.radio).length).toBeGreaterThan(0);
    expect
      .soft(targets.filter((item) => item.w < 48 || item.h < 48).map(text), 'targets of 48 x 48')
      .toStrictEqual([]);
    const [row] = await apply.draftRows(DBW);
    expect(row?.version).toBe(2);
  });

  test('TC-R1-14-64 (gate) the date fields of "Military service" = Yes: axe, no birth-date autocomplete, the form takes the focus', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    await drives.cand(page, P1);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, {})).status()).toBe(200);
    await page.setViewportSize({ width: 1280, height: 900 });
    const main = page.getByRole('main');
    const runs: [string, ThemeName, string][] = [
      ['English, Light', 'light', PAGE],
      ['Bengali', 'light', `/bn${PAGE}`],
      ['High contrast', 'contrast', PAGE],
      ['Dark', 'dark', PAGE],
    ];
    for (const [name, theme, path] of runs) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      await page.goto(path);
      await main.locator('input[name="msp"][value="true"]').check();
      await expect(main.locator('[id="msp_from-day"]')).toBeVisible();
      await expect(main.locator('[id="msp_to-day"]')).toBeVisible();
      // The errors of the 2 dates.
      await main.locator('form button[type="submit"]').click();
      await expect(main.locator('.rb-errsum')).toBeFocused();
      expect.soft(await axeViolations(page), name).toStrictEqual([]);
    }
    // A date of the form is not a birth date: no bday token (WCAG 1.3.5).
    for (const id of ['msp_from', 'msp_to']) {
      for (const part of ['day', 'month', 'year']) {
        await expect(main.locator(`[id="${id}-${part}"]`), `${id}-${part}`).toHaveAttribute(
          'autocomplete',
          'off',
        );
      }
    }
    // An error of the whole section links to the form: the form can take the focus.
    await expect(main.locator('form#rb-apply-form')).toHaveAttribute('tabindex', '-1');
  });
});
