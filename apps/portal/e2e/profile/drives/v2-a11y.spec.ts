// Accessibility of the v2 steps and of the long checklist (R1-61): axe in `en` and `bn` at 1280 and
// 390 px, no horizontal scroll, the width of the new fields, the keyboard order, the names and the
// targets of the checkboxes (TC-R1-61-116, -132).
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { V1280, V390, axeViolations } from '../../helpers';
import { W } from './layout-world';
import { DBW, SVC_H } from './apply-world';
import { P3 } from './drives-world';
import { T1, expect, test } from './upload-world';
import {
  CHECKS_V2_17,
  V2_PERSONAL,
  changePersonalByApi,
  checkboxes,
  draftD4,
  fullProfile,
  openPreview,
  startV2,
  submitButton,
} from './submit-world';

type Lang = 'en' | 'bn';
const LANGS: readonly Lang[] = ['en', 'bn'];
const VIEWPORTS = [
  ['V1280', V1280],
  ['V390', V390],
] as const;

function main(page: Page): Locator {
  return page.getByRole('main');
}

function prefix(lang: Lang): string {
  return lang === 'bn' ? '/bn' : '';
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

/** The scroll width of the page is not more than its width. */
async function noHorizontalScroll(page: Page, where: string): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, where).toBeLessThanOrEqual(0);
}

/** The width of the grid item of a control, as the number of columns of the grid (1 or 2). */
async function spanOf(page: Page, selector: string): Promise<number> {
  return main(page)
    .locator(selector)
    .first()
    .evaluate((control) => {
      let item: Element = control;
      while (
        item.parentElement !== null &&
        !item.parentElement.classList.contains('rb-fieldgrid')
      ) {
        item = item.parentElement;
      }
      const grid = item.parentElement;
      if (grid === null) return 0;
      const style = getComputedStyle(grid);
      const columns = style.gridTemplateColumns.split(' ').map(parseFloat);
      const gap = parseFloat(style.columnGap);
      const width = item.getBoundingClientRect().width;
      const first = columns[0] ?? 0;
      return Math.abs(width - first) <= 2
        ? 1
        : Math.abs(width - (first + (columns[1] ?? 0) + gap)) <= 2
          ? 2
          : -1;
    });
}

/** The keys of the controls that the Tab key reaches, from the first control to the button. */
async function tabOrder(page: Page, first: string): Promise<string[]> {
  await main(page).locator(first).first().focus();
  const order: string[] = [];
  for (let index = 0; index < 60; index += 1) {
    const key = await page.evaluate(() => {
      const active = document.activeElement;
      if (active === null) return '';
      if (active.tagName === 'BUTTON') return 'BUTTON';
      return active.getAttribute('name') ?? active.id;
    });
    if (order[order.length - 1] !== key) order.push(key);
    if (key === 'BUTTON') break;
    await page.keyboard.press('Tab');
  }
  return order;
}

async function settled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

test.describe('v2 steps accessibility', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  for (const lang of LANGS) {
    for (const [name, viewport] of VIEWPORTS) {
      test(`TC-R1-61-116 the v2 steps ${lang} ${name}`, async ({ page, drives, apply }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(viewport);
        await startV2(page, drives, apply, P3);
        // The personal step with govt_employed Yes (the organisation field open).
        await page.goto(`${prefix(lang)}${W}`);
        await expect(main(page).locator('form')).toBeVisible();
        await main(page).locator('input[name="govt_employed"][value="true"]').check();
        await expect(main(page).locator('#govt_organisation')).toBeVisible();
        await settled(page);
        expect(await axeViolations(page), 'personal').toStrictEqual([]);
        await noHorizontalScroll(page, 'personal');
        if (name === 'V1280') {
          expect(await spanOf(page, '[name="govt_employed"]'), 'govt_employed').toBe(1);
          // R1-141: a label of more than 40 characters has 2 columns.
          expect(await spanOf(page, '[name="criminal_case"]'), 'criminal_case').toBe(2);
          expect(await spanOf(page, '#govt_organisation'), 'govt_organisation').toBe(2);
        }
        const personalNames = await controlNames(page);
        const personalTab = await tabOrder(page, `[name="${personalNames[0] ?? ''}"]`);
        expect(personalTab.slice(0, -1)).toStrictEqual(personalNames);

        // The service step with every conditional field open.
        await main(page).locator('input[name="criminal_case"][value="false"]').check();
        await main(page)
          .locator('input[name="govt_organisation"], #govt_organisation')
          .first()
          .fill('KP');
        expect(
          (
            await apply.save(page, 'personal', 1, {
              ...V2_PERSONAL,
              govt_employed: true,
              govt_organisation: 'KP',
            })
          ).status(),
        ).toBe(200);
        await page.goto(`${prefix(lang)}${W}`);
        await expect(main(page).locator('input[name="msp"]').first()).toBeVisible();
        await main(page).locator('input[name="service_group"][value="H"]').check();
        await main(page).locator('input[name="nco"][value="true"]').check();
        await main(page).locator('input[name="msp"][value="true"]').check();
        await expect(main(page).locator('#msp_discipline')).toBeVisible();
        await expect(main(page).locator('#nco_registration_no')).toBeVisible();
        await settled(page);
        expect(await axeViolations(page), 'service').toStrictEqual([]);
        await noHorizontalScroll(page, 'service');
        if (name === 'V1280') {
          expect(await spanOf(page, '[name="msp_area"]'), 'msp_area').toBe(1);
          expect(await spanOf(page, '#msp_discipline'), 'msp_discipline').toBe(1);
        }
        const serviceNames = await controlNames(page);
        const serviceTab = await tabOrder(page, `[name="${serviceNames[0] ?? ''}"]`);
        expect(serviceTab.slice(0, -1)).toStrictEqual(serviceNames);
      });
    }
  }
});

test.describe('the long checklist accessibility', () => {
  test.beforeEach(async ({ drives }) => {
    await drives.setClock(T1);
  });

  for (const lang of LANGS) {
    for (const [name, viewport] of VIEWPORTS) {
      test(`TC-R1-61-132 the 17 boxes ${lang} ${name}`, async ({ page, drives, apply, upload }) => {
        test.setTimeout(240_000);
        await page.setViewportSize(viewport);
        await draftD4(page, drives, apply, upload, P3, 2);
        await fullProfile(page);
        await changePersonalByApi(page, { community: 'garwali' });
        const version = Number((await apply.draftRows(DBW))[0]?.version);
        expect(
          (
            await apply.save(page, 'service', version, {
              ...SVC_H(3, 0, 0),
              nco: true,
              nco_registration_no: 'NCO/123',
            })
          ).status(),
        ).toBe(200);
        await openPreview(page, lang);
        const boxes = checkboxes(page);
        await expect(boxes).toHaveCount(17);
        await settled(page);
        expect(await axeViolations(page), 'preview').toStrictEqual([]);
        await noHorizontalScroll(page, 'preview');

        // Each box has its text as its accessible name.
        for (const [index, box] of (await boxes.all()).entries()) {
          const text = (await box.locator('xpath=ancestor::label[1]').innerText()).trim();
          expect(text, `box ${String(index)}`).not.toBe('');
          await expect(box).toHaveAccessibleName(text);
          if (lang === 'en') await expect(box).toHaveAccessibleName(CHECKS_V2_17[index] ?? '');
        }

        // Tab and Space only: the 17 boxes in list order, then the declaration, the place, Submit.
        await boxes.first().focus();
        const ids: string[] = [];
        for (let index = 0; index < 17; index += 1) {
          const id = await page.evaluate(() => document.activeElement?.id ?? '');
          ids.push(id);
          await page.keyboard.press('Space');
          await page.keyboard.press('Tab');
        }
        const listIds = await boxes.evaluateAll((items) => items.map((item) => item.id));
        expect(ids).toStrictEqual(listIds);
        for (const box of await boxes.all()) await expect(box).toBeChecked();
        await expect(main(page).locator('#preview-declaration')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(main(page).locator('#preview-place')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(submitButton(page, t(lang, 'preview.submit'))).toBeFocused();

        if (name === 'V390') {
          for (const [index, box] of (await boxes.all()).entries()) {
            const target = await box.locator('xpath=ancestor::label[1]').boundingBox();
            expect(target?.width ?? 0, `box ${String(index)} width`).toBeGreaterThanOrEqual(44);
            expect(target?.height ?? 0, `box ${String(index)} height`).toBeGreaterThanOrEqual(44);
          }
          const cut = await main(page)
            .locator('#preview-checklist label.rb-choice span')
            .evaluateAll((items) =>
              items
                .filter(
                  (item) =>
                    item.scrollWidth > item.clientWidth + 1 ||
                    item.scrollHeight > item.clientHeight + 1,
                )
                .map((item) => item.textContent),
            );
          expect(cut).toStrictEqual([]);
        }
      });
    }
  }
});
