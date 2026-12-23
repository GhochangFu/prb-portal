// The step card of layout A (R1-59): the head and the foot, the 2 groups, the read-only profile
// values, the field grid at each width and with A+, and the compact sizes of the form screens.
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { V1024, V1199, V1200, V1280, V390, V767, V768, setDisplayCookies } from '../../helpers';
import { ORIGIN } from '../world';
import { P6, T1, expect, test } from './apply-world';
import {
  NAME,
  SAVED,
  W,
  boxOf,
  cutTexts,
  draftD1,
  draftD2,
  fillHG8,
  started,
  stepCard,
  stepper,
} from './layout-world';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function h2(page: Page, name: string): Locator {
  return main(page).getByRole('heading', { level: 2, name, exact: true });
}

/** HG8 by the values of the radios (each language). */
async function fillHG8ByValue(page: Page): Promise<void> {
  await page.locator('input[name="service_group"][value="H"]').check();
  await page.locator('input[name="msp"][value="true"]').check();
  await expect(page.locator('#msp_to-day')).toBeVisible();
}

// The names of the controls of the step card, in the order of the page, each name once.
async function controlNames(page: Page): Promise<string[]> {
  return stepCard(page).evaluate((card) => {
    const names: string[] = [];
    for (const control of Array.from(card.querySelectorAll('input, select'))) {
      const name = control.getAttribute('name') ?? control.id;
      if (!names.includes(name)) names.push(name);
    }
    return names;
  });
}

/** The number of tracks of the computed grid-template-columns of the field grid. */
async function tracks(page: Page): Promise<number> {
  return stepCard(page)
    .locator('.rb-fieldgrid')
    .first()
    .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
}

/** The labels of the grids that overlap a grid item of another column, and the cut labels. */
async function labelProblems(page: Page): Promise<string[]> {
  return stepCard(page)
    .locator('.rb-fieldgrid')
    .evaluateAll((grids) =>
      grids.flatMap((grid) => {
        const items = Array.from(grid.children);
        return Array.from(grid.querySelectorAll('.rb-label, .rb-legend')).flatMap((label) => {
          if (label.getClientRects().length === 0) return [];
          const box = label.getBoundingClientRect();
          const own = items.find((item) => item.contains(label));
          const problems: string[] = [];
          if (label.scrollWidth > label.clientWidth + 1) problems.push(`cut ${label.textContent}`);
          for (const item of items) {
            if (item === own) continue;
            const other = item.getBoundingClientRect();
            if (
              box.left < other.right - 0.5 &&
              other.left < box.right - 0.5 &&
              box.top < other.bottom - 0.5 &&
              other.top < box.bottom - 0.5
            ) {
              problems.push(`overlap ${label.textContent}`);
            }
          }
          return problems;
        });
      }),
    );
}

test.describe('the step card of layout A', () => {
  test.beforeEach(async ({ page, drives }) => {
    await drives.setClock(T1);
    await page.setViewportSize(V1280);
  });

  test('TC-R1-59-13 TC-R1-97-76 step card head and foot; no "Save draft"', async ({
    page,
    drives,
    apply,
  }) => {
    const cases = [
      { make: started, title: 'Personal details', step: 'Step 1 of 5', saved: '' },
      { make: draftD1, title: 'Service', step: 'Step 2 of 5', saved: SAVED },
      { make: draftD2, title: 'Education', step: 'Step 3 of 5', saved: SAVED },
    ];
    for (const { make, title, step, saved } of cases) {
      await make(page, drives, apply);
      await page.goto(W);
      const card = stepCard(page);
      await expect(card).toHaveCount(1);
      expect(await card.evaluate((element) => element.tagName)).toBe('SECTION');
      const heading = card.getByRole('heading', { level: 2 });
      await expect(heading).toHaveText(title);
      const headingId = await heading.getAttribute('id');
      await expect(card).toHaveAttribute('aria-labelledby', headingId ?? '-');
      await expect(card.locator('.rb-stepcard-step')).toHaveText(step);
      const savedText = card.locator('.rb-stepcard-saved');
      await expect(savedText).toHaveText(saved);
      if (saved !== '') {
        const head = await boxOf(card.locator('.rb-stepcard-head'));
        const text = await savedText.evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return range.getBoundingClientRect().right;
        });
        expect(head.right - text, title).toBeLessThanOrEqual(20);
      }
      const foot = card.locator('.rb-stepcard-foot');
      const primary = foot.locator('button.rb-btn-primary');
      await expect(primary).toHaveCount(1);
      await expect(primary).toHaveText('Save and continue');
      await expect(primary).toHaveAttribute('type', 'submit');
      expect(
        await primary.evaluate((button) => button.closest('form#rb-apply-form') !== null),
      ).toBe(true);
      const note = foot.getByText('Fields marked * are required.', { exact: true });
      await expect(note).toBeVisible();
      // R1-97: the button is at the right side and the note at the left side (before: the note at
      // the right side).
      const footBox = await boxOf(foot);
      expect(footBox.right - (await boxOf(primary)).right, title).toBeLessThanOrEqual(20);
      expect((await boxOf(note)).left - footBox.left, title).toBeLessThanOrEqual(20);
      await expect(main(page).getByRole('button', { name: 'Save draft' })).toHaveCount(0);
    }
  });

  test('TC-R1-59-14 title line and main grid on a phone', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    await page.setViewportSize(V390);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    const h1 = main(page).getByRole('heading', { level: 1 });
    await expect(h1).toHaveText(NAME);
    expect((await boxOf(main(page).locator('dl.rb-strip'))).top).toBeGreaterThanOrEqual(
      (await boxOf(h1)).bottom - 0.5,
    );
    const card = await boxOf(stepCard(page));
    const side = await boxOf(main(page).locator('.rb-workspace-side'));
    expect(side.top).toBeGreaterThanOrEqual(card.bottom - 0.5);
    expect(Math.abs(side.width - card.width)).toBeLessThanOrEqual(1);
    const foot = stepCard(page).locator('.rb-stepcard-foot');
    const content = await foot.evaluate((element) => {
      const style = getComputedStyle(element);
      return (
        element.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        parseFloat(style.borderLeftWidth) -
        parseFloat(style.borderRightWidth)
      );
    });
    const button = await boxOf(foot.getByRole('button', { name: 'Save and continue' }));
    expect(Math.abs(button.width - content)).toBeLessThanOrEqual(1);
    expect(button.height).toBeGreaterThanOrEqual(44);
    await expect(stepper(page).getByText('Step 2 of 5: Service', { exact: true })).toBeVisible();
    await expect(stepCard(page).locator('.rb-stepcard-saved')).toHaveText(SAVED);
    await expect(stepCard(page).locator('.rb-stepcard-saved')).toBeVisible();
    await expect(stepCard(page).locator('.rb-stepcard-step')).toBeHidden();
    expect(await cutTexts(page, '.rb-stepcard-head *')).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });

  test('TC-R1-59-20 TC-R1-97-76 step 1: the group "From your profile"', async ({
    page,
    drives,
    apply,
  }) => {
    await started(page, drives, apply);
    await page.goto(W);
    const body = stepCard(page).locator('.rb-stepcard-body');
    const head = body.locator('.rb-grouphead').filter({
      has: page.getByRole('heading', { level: 3, name: 'From your profile', exact: true }),
    });
    await expect(head).toHaveCount(1);
    await expect(head.getByRole('link', { name: 'Edit profile' })).toHaveAttribute(
      'href',
      '/profile',
    );
    const fields = body.locator('.rb-rofield');
    await expect(fields).toHaveCount(5);
    const expected = [
      ['Date of birth', '15 June 1995'],
      ['Gender', 'Male'],
      ['Category', 'General'],
      ['State of domicile', 'West Bengal'],
      ['Economically weaker section', 'No'],
    ];
    for (const [index, [label, value]] of expected.entries()) {
      const field = fields.nth(index);
      await expect(field.locator('.rb-label')).toHaveText(label ?? '');
      await expect(field.locator('.rb-rofield-value')).toHaveText(value ?? '');
      // R1-97: a text in the read card (before: a box with a dashed border of 1 px).
      await expect(field.locator('.rb-rofield-value')).toHaveCSS('border-top-width', '0px');
    }
    await expect(stepCard(page).locator('input[name], select[name], textarea[name]')).toHaveCount(
      0,
    );
    await expect(main(page)).not.toContainText('From your profile.');
    await expect(main(page).getByRole('link', { name: 'Edit profile' })).toHaveCount(1);
    await expect(
      main(page).getByRole('heading', { level: 3, name: 'For this advertisement' }),
    ).toHaveCount(0);

    const request = page.waitForRequest((sent) => sent.method() === 'PUT');
    await stepCard(page).getByRole('button', { name: 'Save and continue' }).click();
    expect((await request).postDataJSON()).toEqual({ version: 1, values: {} });
  });

  test('TC-R1-59-21 step 1 with both groups', async ({ page, drives, apply }) => {
    await started(page, drives, apply, P6);
    await page.goto(W);
    await expect(h2(page, 'Personal details')).toBeVisible();
    await expect(stepCard(page).getByRole('heading', { level: 3 })).toHaveText([
      'From your profile',
      'For this advertisement',
    ]);
    const second = stepCard(page).locator('.rb-fieldgrid').nth(1);
    const group = second.getByRole('group', { name: 'Transgender declaration' });
    await expect(group).toBeVisible();
    for (const name of ['Yes', 'No']) {
      await expect(group.getByRole('radio', { name })).not.toBeChecked();
    }
    const heads = stepCard(page).locator('.rb-grouphead');
    await expect(heads.nth(0).getByRole('link', { name: 'Edit profile' })).toHaveCount(1);
    await expect(heads.nth(1).getByRole('link', { name: 'Edit profile' })).toHaveCount(0);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(main(page).getByRole('heading', { level: 2 }).first()).toHaveText(
      'Personal details',
    );
    await expect(main(page).locator('h4, h5, h6')).toHaveCount(0);
    for (const heading of await stepCard(page).locator('h3').all()) {
      const style = await heading.evaluate((element) => {
        const computed = getComputedStyle(element);
        return { transform: computed.textTransform, caps: computed.fontVariantCaps };
      });
      expect(style.transform === 'uppercase' || style.caps === 'small-caps').toBe(true);
    }
  });

  test('TC-R1-59-22 steps 2 and 3 have only "For this advertisement"', async ({
    page,
    drives,
    apply,
  }) => {
    for (const [make, title, names] of [
      [draftD1, 'Service', ['service_group', 'nco', 'msp']],
      [draftD2, 'Education', ['class_x_year', 'hs_passed']],
    ] as const) {
      await make(page, drives, apply);
      await page.goto(W);
      await expect(h2(page, title)).toBeVisible();
      await expect(
        stepCard(page).getByRole('heading', { level: 3, name: 'For this advertisement' }),
      ).toHaveCount(1);
      await expect(
        stepCard(page).getByRole('heading', { level: 3, name: 'From your profile' }),
      ).toHaveCount(0);
      await expect(stepCard(page).getByRole('link', { name: 'Edit profile' })).toHaveCount(0);
      const controls = await controlNames(page);
      if (title === 'Service') expect(controls).toEqual(names);
      else expect(controls.slice(0, names.length)).toEqual(names);
    }
  });

  test('TC-R1-59-26 grid columns and side column at each width', async ({
    page,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await draftD1(page, drives, apply);
    const cases = [
      [V1280, 3, true],
      [V1200, 3, true],
      [V1199, 2, false],
      [V1024, 2, false],
      [V768, 2, false],
      [V767, 1, false],
      [V390, 1, false],
    ] as const;
    for (const [viewport, columns, beside] of cases) {
      const where = String(viewport.width);
      await page.setViewportSize(viewport);
      await page.goto(W);
      await expect(h2(page, 'Service')).toBeVisible();
      await fillHG8(page);
      expect(await tracks(page), where).toBe(columns);
      const grid = stepCard(page).locator('.rb-fieldgrid').first();
      const layout = await grid.evaluate((element) => {
        const style = getComputedStyle(element);
        const cols = style.gridTemplateColumns.split(' ').map(parseFloat);
        const items = Array.from(element.children).map((item, index) => {
          const box = item.getBoundingClientRect();
          return { index, top: Math.round(box.top), left: Math.round(box.left), width: box.width };
        });
        return {
          cols,
          gap: parseFloat(style.columnGap),
          width: element.getBoundingClientRect().width,
          items,
        };
      });
      const first = layout.items[0];
      const expected =
        columns === 3 ? (layout.cols[0] ?? 0) + (layout.cols[1] ?? 0) + layout.gap : layout.width;
      expect(Math.abs((first?.width ?? 0) - expected), where).toBeLessThanOrEqual(1);
      const sorted = [...layout.items].sort((a, b) => a.top - b.top || a.left - b.left);
      expect(
        sorted.map((item) => item.index),
        where,
      ).toEqual(layout.items.map((item) => item.index));

      const card = await boxOf(stepCard(page));
      const side = await boxOf(main(page).locator('.rb-workspace-side'));
      if (beside) {
        expect(side.left, where).toBeGreaterThan(card.right);
        expect(Math.abs(side.width - 300), where).toBeLessThanOrEqual(0.5);
      } else {
        expect(side.top, where).toBeGreaterThanOrEqual(card.bottom - 0.5);
        expect(Math.abs(side.width - card.width), where).toBeLessThanOrEqual(1);
      }
      const scroll = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll.scroll, where).toBe(scroll.client);
    }
  });

  test('TC-R1-59-58 (review) the 3 boxes of a date field are on 1 line in a grid cell', async ({
    page,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await draftD1(page, drives, apply);
    const widths = [1280, 1200, 1199, 1000, 768];
    for (const lang of ['en', 'bn'] as const) {
      for (const width of widths) {
        const where = `${lang} ${String(width)}`;
        await page.setViewportSize({ width, height: 800 });
        await page.goto(lang === 'bn' ? `/bn${W}?section=service` : `${W}?section=service`);
        await fillHG8ByValue(page);
        for (const field of ['msp_from', 'msp_to']) {
          const tops = await Promise.all(
            ['day', 'month', 'year'].map(async (part) =>
              Math.round((await boxOf(page.locator(`#${field}-${part}`))).top),
            ),
          );
          expect(new Set(tops).size, `${where} ${field} ${tops.join(' ')}`).toBe(1);
        }
        expect(await cutTexts(page, '.rb-dob .rb-label'), where).toEqual([]);
      }
    }
  });

  test('TC-R1-59-27 a step of 6 to 8 fields fits on 1 screen at 1280 px', async ({
    page,
    drives,
    apply,
  }) => {
    const check = async (where: string): Promise<void> => {
      const parts: [string, Locator][] = [
        ['Save and continue', stepCard(page).getByRole('button', { name: 'Save and continue' })],
        ['banner', page.getByRole('banner')],
        ['breadcrumb', main(page).getByRole('navigation', { name: 'Breadcrumb' })],
        ['h1', main(page).getByRole('heading', { level: 1 })],
        ['strip', main(page).locator('dl.rb-strip')],
        ['stepper', stepper(page)],
      ];
      const items = stepCard(page).locator('.rb-fieldgrid > *');
      for (const [index, item] of (await items.all()).entries()) {
        parts.push([`item ${String(index + 1)}`, item]);
      }
      for (const [name, locator] of parts) {
        const box = await boxOf(locator);
        expect(box.top, `${where} ${name}`).toBeGreaterThanOrEqual(0);
        expect(box.bottom, `${where} ${name}`).toBeLessThanOrEqual(800);
      }
    };
    await draftD1(page, drives, apply);
    await page.goto(W);
    await expect(h2(page, 'Service')).toBeVisible();
    await fillHG8(page);
    await page.evaluate(() => {
      window.scrollTo(0, 0);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await check('(a)');

    await started(page, drives, apply, P6);
    await page.goto(W);
    await expect(h2(page, 'Personal details')).toBeVisible();
    await check('(b)');
  });

  test('TC-R1-59-28 with A+ the grid has fewer columns; no label is cut', async ({
    page,
    context,
    drives,
    apply,
  }) => {
    test.setTimeout(90_000);
    await draftD1(page, drives, apply);
    await setDisplayCookies(context, { size: '120' }, ORIGIN);
    for (const path of [W, `/bn${W}`]) {
      for (const viewport of [V1280, V1200]) {
        const where = `${path} ${String(viewport.width)}`;
        await page.setViewportSize(viewport);
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('data-text-size', '120');
        await expect(stepCard(page)).toBeVisible();
        await fillHG8ByValue(page);
        expect(await tracks(page), where).toBe(2);
        expect(
          await cutTexts(page, '.rb-label, .rb-legend, .rb-choice span, .rb-hstep-name'),
          where,
        ).toEqual([]);
        expect(await labelProblems(page), where).toEqual([]);
        expect(await page.evaluate(findReflowProblems, viewport.width), where).toEqual([]);
      }
    }
  });

  test('TC-R1-59-44 the form screens use the compact sizes', async ({ page, drives, apply }) => {
    await draftD1(page, drives, apply);
    const cases = [
      { path: W, viewport: V1280, input: 38, label: '12.5px', body: '14px', target: 24 },
      { path: W, viewport: V390, input: 44, label: '14px', body: '16px', target: 44 },
      { path: `/bn${W}`, viewport: V1280, input: 38, label: '13.5px', body: '15px', target: 24 },
      { path: `/bn${W}`, viewport: V390, input: 44, label: '15px', body: '17px', target: 44 },
    ];
    for (const { path, viewport, input, label, body, target } of cases) {
      const where = `${path} ${String(viewport.width)}`;
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(stepCard(page)).toBeVisible();
      await page.locator('input[name="service_group"][value="H"]').check();
      await expect(page.locator('#service_years')).toBeVisible();
      for (const selector of [
        '.rb-stepcard',
        '.rb-fieldgrid',
        '.rb-hstepper',
        '.rb-strip',
        '.rb-sidecol',
      ]) {
        const matches = await main(page)
          .locator(selector)
          .first()
          .evaluate((element) =>
            element.matches('.rb-portal .rb-compact, .rb-portal .rb-compact *'),
          );
        expect(matches, `${where} ${selector}`).toBe(true);
      }
      expect((await boxOf(page.locator('#service_years'))).height, where).toBeCloseTo(input, 0);
      const labelStyle = await page.locator('label[for="service_years"]').evaluate((element) => {
        const computed = getComputedStyle(element);
        return { size: computed.fontSize, weight: computed.fontWeight };
      });
      expect(labelStyle.size, where).toBe(label);
      if (path === W && viewport === V1280) expect(labelStyle.weight, where).toBe('600');
      await expect(stepCard(page), where).toHaveCSS('font-size', body);
      const choices = page
        .getByRole('group', { name: /^(Service group|পরিষেবা গোষ্ঠী)$/ })
        .locator('.rb-choice');
      const count = await choices.count();
      expect(count, where).toBeGreaterThan(0);
      for (let index = 0; index < count; index += 1) {
        const box = await boxOf(choices.nth(index));
        expect(box.width, `${where} choice ${String(index)}`).toBeGreaterThanOrEqual(target);
        expect(box.height, `${where} choice ${String(index)}`).toBeGreaterThanOrEqual(target);
      }
    }
  });
});
