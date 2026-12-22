// The edit forms of the profile in layout A (R1-78, revamp §6.5): the form card in the place of
// the read card, the field grid with 3 columns and the spans, the conditional fields, the address
// and qualification blocks, the languages and the Aadhaar form, the columns at each width, the
// compact sizes, the first screen, and the errors in the grid cell of their field (TC-R1-78-06,
// -07 (edit), -13 to -19, -26, -31, -34). The test data is synthetic.
import { formatNumber, t, type Lang, type MessageKey } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { V1199, V1200, V1280, V375, V767, V768 } from '../../helpers';
import { expect, test } from '../fixtures';
import { rowValue } from '../page-helpers';
import { ORIGIN } from '../world';
import {
  atTop,
  boxOf,
  columnsOf,
  contentBoxOf,
  cutTexts,
  emptyA2,
  FORMS,
  fullA1,
  langPath,
  loaded,
  oldA1,
  recordPuts,
  type Box,
} from './world-a';

const LANGS: readonly Lang[] = ['en', 'bn'];
const PERSONAL_PUT = '/candidate/v1/profile/personal';

function near(actual: number, expected: number, label: string, tolerance = 1): void {
  expect(
    Math.abs(actual - expected),
    `${label}: ${String(actual)} / ${String(expected)}`,
  ).toBeLessThanOrEqual(tolerance);
}

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
}

/** The field grid that holds the control with the id. */
function grid(page: Page, id: string): Locator {
  return page.locator('.rb-fieldgrid', { has: page.locator(`#${id}`) });
}

/** The child of the grid that holds the control with the id. */
function cell(page: Page, id: string): Locator {
  return grid(page, id).locator(':scope > *', { has: page.locator(`#${id}`) });
}

async function cellBox(page: Page, id: string): Promise<Box> {
  return boxOf(cell(page, id));
}

/** The 2 cells are on the same row: their tops are equal within 1 px. */
async function sameRow(page: Page, a: string, b: string): Promise<void> {
  near((await cellBox(page, b)).top, (await cellBox(page, a)).top, `${a} / ${b} top`);
}

async function styleOf(locator: Locator, property: string): Promise<string> {
  return locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
}

function saveButton(page: Page, lang: Lang = 'en'): Locator {
  return page.locator('main').getByRole('button', { name: t(lang, 'profile.save'), exact: true });
}

async function saveAndWait(page: Page, path: string, lang: Lang = 'en'): Promise<number> {
  const answer = page.waitForResponse(
    (r) => r.request().method() === 'PUT' && new URL(r.url()).pathname === path,
  );
  await saveButton(page, lang).click();
  return (await answer).status();
}

/** The ids of the controls of main form in DOM order. */
async function controlIds(page: Page): Promise<string[]> {
  return page
    .locator('main form')
    .evaluate((form) => [...form.querySelectorAll('input[id], select[id]')].map((c) => c.id));
}

/** The boxes of the direct children of the grid, relative to the top left of the grid (a scroll does not move them). */
async function cellBoxes(locator: Locator): Promise<Box[]> {
  return locator.evaluate((element) => {
    const g = element.getBoundingClientRect();
    return [...element.children].map((child) => {
      const r = child.getBoundingClientRect();
      return {
        top: r.top - g.top,
        bottom: r.bottom - g.top,
        left: r.left - g.left,
        right: r.right - g.left,
        width: r.width,
        height: r.height,
      };
    });
  });
}

function noOverlap(boxes: readonly Box[], at: string): void {
  for (const [i, a] of boxes.entries()) {
    for (const [j, b] of boxes.entries()) {
      if (j <= i) continue;
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      expect(x > 0.5 && y > 0.5, `${at}: cells ${String(i)} and ${String(j)} overlap`).toBe(false);
    }
  }
}

async function px(locator: Locator, property: string): Promise<number> {
  return parseFloat(await styleOf(locator, property));
}

test.describe('the edit forms of the profile in layout A', () => {
  test('TC-R1-78-13 the personal form: 3 columns and the spans', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await open(page, '/profile?edit=personal');
    await expect(page.locator('#personal form')).toBeVisible();
    let previous = await boxOf(page.locator('#personal'));
    for (const id of ['contact', 'address', 'education', 'languages']) {
      await expect(page.locator(`#${id}`).locator('xpath=self::section')).toHaveCount(1);
      await expect(page.locator(`#${id}`)).toHaveClass(/\brb-profile-sec\b/);
      const box = await boxOf(page.locator(`#${id}`));
      expect(box.top, id).toBeGreaterThanOrEqual(previous.bottom - 0.5);
      previous = box;
    }
    await expect(page.locator('#personal form h2')).toHaveText('Personal details');
    const h3 = page.locator('#personal form h3');
    await expect(h3).toHaveCount(1);
    await expect(h3).toHaveText('Details from your registration');
    expect(await styleOf(h3, 'text-transform')).toBe('uppercase');

    const ro = page.locator('#personal form .rb-rofield');
    // R1-93: the 3rd read-only value is the locked state of permanent residence.
    await expect(ro).toHaveCount(3);
    await expect(ro.nth(2).locator('.rb-label')).toHaveText('State of permanent residence');
    await expect(ro.nth(2).locator('.rb-rofield-value')).toHaveText('West Bengal');
    const name = ro.nth(0);
    await expect(name.locator('.rb-label')).toHaveText("Candidate's name");
    await expect(name.locator('.rb-rofield-value')).toHaveText('ANANYA MONDAL');
    await expect(name.locator('.rb-hint')).toHaveText('As in your Madhyamik certificate');
    const label = await boxOf(name.locator('.rb-label'));
    const hint = await boxOf(name.locator('.rb-hint'));
    const value = await boxOf(name.locator('.rb-rofield-value'));
    expect(hint.top).toBeGreaterThanOrEqual(label.bottom - 0.5);
    expect(value.top).toBeGreaterThanOrEqual(hint.bottom - 0.5);
    await expect(ro.nth(1).locator('.rb-label')).toHaveText('Date of birth');
    await expect(ro.nth(1).locator('.rb-rofield-value')).toHaveText('14 August 2003');
    for (const index of [0, 1]) {
      expect(await styleOf(ro.nth(index).locator('.rb-rofield-value'), 'border-top-style')).toBe(
        'dashed',
      );
      await expect(ro.nth(index).locator('input')).toHaveCount(0);
    }

    expect(await columnsOf(grid(page, 'fatherName'))).toBe(3);
    const c = (await cellBox(page, 'gender')).width;
    const g = await px(grid(page, 'fatherName'), 'column-gap');
    for (const id of ['fatherName', 'motherName']) {
      near((await cellBox(page, id)).width, 2 * c + g, `${id} width`);
    }
    const ones = ['gender', 'category', 'maritalStatus', 'husbandName', 'religion', 'community'];
    for (const id of ones) near((await cellBox(page, id)).width, c, `${id} width`);

    const order = ['fatherName', 'motherName', ...ones];
    expect(await controlIds(page)).toStrictEqual(order);
    for (let i = 1; i < order.length; i += 1) {
      const a = await cellBox(page, order[i - 1] ?? '');
      const b = await cellBox(page, order[i] ?? '');
      const under = b.top >= a.bottom - 0.5;
      const right = Math.abs(b.top - a.top) <= 1 && b.left > a.left;
      expect(under || right, `${order[i - 1] ?? ''} -> ${order[i] ?? ''}`).toBe(true);
    }
    await sameRow(page, 'gender', 'category');
    await sameRow(page, 'gender', 'maritalStatus');
    await expect(page.locator('#fatherName')).toHaveValue('SUBRATA MONDAL');
  });

  test('TC-R1-78-14 the conditional fields keep the grid', async ({ page, world }) => {
    await oldA1(page, world);
    await page.setViewportSize(V1280);
    await open(page, '/profile?edit=personal');
    const personalGrid = grid(page, 'fatherName');
    const first = await cellBoxes(personalGrid);
    noOverlap(first, 'start');
    await expect(page.locator('#husbandName')).toHaveCount(0);

    const marital = page.locator('#maritalStatus');
    await marital.focus();
    await marital.selectOption('married');
    await expect(marital).toBeFocused();
    await expect(page.locator('#husbandName')).toHaveCount(1);
    const ids = await controlIds(page);
    expect(ids[ids.indexOf('maritalStatus') + 1]).toBe('husbandName');
    const husband = await cellBox(page, 'husbandName');
    expect(husband.top).toBeGreaterThanOrEqual((await cellBox(page, 'maritalStatus')).bottom - 0.5);
    const gender = await cellBox(page, 'gender');
    near(husband.left, gender.left, 'husband left');
    near(husband.width, gender.width, 'husband width');
    await expect(page.locator('label[for="husbandName"] .rb-req')).toHaveCount(0);
    noOverlap(await cellBoxes(personalGrid), 'married');

    await marital.selectOption('unmarried');
    await expect(page.locator('#husbandName')).toHaveCount(0);
    const back = await cellBoxes(personalGrid);
    expect(back).toHaveLength(first.length);
    for (const [index, box] of back.entries()) {
      const before = first[index];
      if (before === undefined) throw new Error('no box');
      near(box.left, before.left, `cell ${String(index)} left`);
      near(box.top, before.top, `cell ${String(index)} top`);
      near(box.width, before.width, `cell ${String(index)} width`);
    }

    const religion = page.locator('#religion');
    await religion.focus();
    await religion.selectOption('other');
    await expect(religion).toBeFocused();
    await expect(page.locator('#religionOther')).toHaveCount(1);
    const after = await controlIds(page);
    expect(after[after.indexOf('religion') + 1]).toBe('religionOther');
    await sameRow(page, 'religion', 'religionOther');
    expect((await cellBox(page, 'religionOther')).left).toBeGreaterThan(
      (await cellBox(page, 'religion')).left,
    );
    await expect(page.locator('label[for="religionOther"] .rb-req')).toHaveCount(1);
    noOverlap(await cellBoxes(personalGrid), 'other');

    await religion.selectOption('hinduism');
    await expect(page.locator('#religionOther')).toHaveCount(0);
    noOverlap(await cellBoxes(personalGrid), 'hinduism');
  });

  test('TC-R1-78-15 the address form: the block and the confirmation', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await open(page, '/profile?edit=address');
    await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
    const body = await contentBoxOf(page.locator('#address .rb-profile-sec-body'));
    const permanent = page.getByRole('group', { name: 'Permanent address', exact: true });
    near((await boxOf(permanent)).width, body.width, 'block width');

    near(
      (await cellBox(page, 'permanent-line')).width,
      (await boxOf(grid(page, 'permanent-line'))).width,
      'line width',
    );
    // R1-93 (owner answer Q7 b): the saved state is locked. Its read-only value takes the 2 cells of
    // the state and the confirmation.
    await expect(page.locator('#confirmPermanentStateCode')).toHaveCount(0);
    await sameRow(page, 'permanent-stateCode', 'permanent-districtCode');
    expect((await cellBox(page, 'permanent-districtCode')).left).toBeGreaterThan(
      (await cellBox(page, 'permanent-stateCode')).left,
    );
    const c = (await cellBox(page, 'permanent-districtCode')).width;
    const g = await px(grid(page, 'permanent-line'), 'column-gap');
    near((await cellBox(page, 'permanent-stateCode')).width, 2 * c + g, 'locked state width');
    await sameRow(page, 'permanent-policeStationCode', 'permanent-postOffice');
    near((await cellBox(page, 'permanent-postOffice')).width, 2 * c + g, 'post office width');
    await sameRow(page, 'permanent-pinCode', 'permanent-railwayStation');
    await expect(page.locator('#permanent-pinCode')).toHaveAttribute('inputmode', 'numeric');
    near((await cellBox(page, 'permanent-railwayStation')).width, 2 * c + g, 'station width');
    const rows = [
      'permanent-line',
      'permanent-stateCode',
      'permanent-policeStationCode',
      'permanent-pinCode',
    ];
    for (let i = 1; i < rows.length; i += 1) {
      expect((await cellBox(page, rows[i] ?? '')).top, rows[i]).toBeGreaterThanOrEqual(
        (await cellBox(page, rows[i - 1] ?? '')).bottom - 0.5,
      );
    }
    await expect(permanent.locator('input, select')).toHaveCount(8);

    const question = page.getByRole('group', { name: t('en', 'profile.communicationSame') });
    const questionBox = await boxOf(question);
    expect(questionBox.top).toBeGreaterThanOrEqual((await boxOf(permanent)).bottom - 0.5);
    near(questionBox.width, body.width, 'question width');
    const yes = await boxOf(question.locator('label.rb-choice').nth(0));
    const no = await boxOf(question.locator('label.rb-choice').nth(1));
    near(no.top, yes.top, 'Yes and No on 1 line');

    await question.getByLabel('No', { exact: true }).check();
    const communication = page.getByRole('group', {
      name: 'Address for communication',
      exact: true,
    });
    await expect(communication).toBeVisible();
    const commBox = await boxOf(communication);
    expect(commBox.top).toBeGreaterThanOrEqual((await boxOf(question)).bottom - 0.5);
    near(commBox.width, body.width, 'communication width');
    await expect(communication.locator('input, select')).toHaveCount(7);
    await expect(communication.locator('#confirmPermanentStateCode')).toHaveCount(0);
    near(
      (await cellBox(page, 'communication-line')).width,
      (await boxOf(grid(page, 'communication-line'))).width,
      'communication line width',
    );
  });

  test('TC-R1-78-16 the education form: the qualification blocks', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await open(page, '/profile?edit=education');
    const body = await contentBoxOf(page.locator('#education .rb-profile-sec-body'));
    const blocks = page.locator('#education form fieldset.rb-profile-block');
    await expect(blocks).toHaveCount(2);
    for (const n of [1, 2]) {
      const block = page.getByRole('group', { name: `Qualification ${String(n)}` });
      near((await boxOf(block)).width, body.width, `block ${String(n)} width`);
    }
    const c = (await cellBox(page, 'items-0-level')).width;
    const g = await px(grid(page, 'items-0-level'), 'column-gap');
    await sameRow(page, 'items-0-level', 'items-0-board');
    near((await cellBox(page, 'items-0-board')).width, 2 * c + g, 'board width');
    await sameRow(page, 'items-0-year', 'items-0-rollNumber');
    await sameRow(page, 'items-0-year', 'items-0-marks');
    await expect(page.locator('#items-0-year')).toHaveAttribute('inputmode', 'numeric');
    await expect(page.locator('#items-0-marks')).toHaveAttribute('inputmode', 'decimal');
    const remove1 = page.getByRole('button', { name: 'Remove Qualification 1', exact: true });
    near(
      (await boxOf(remove1)).bottom,
      (await boxOf(page.locator('#items-0-grade'))).bottom,
      'grade and Remove bottoms',
    );
    const rowTops = [
      await cellBox(page, 'items-0-level'),
      await cellBox(page, 'items-0-year'),
      await cellBox(page, 'items-0-grade'),
    ];
    expect(rowTops[1]?.top).toBeGreaterThanOrEqual((rowTops[0]?.bottom ?? 0) - 0.5);
    expect(rowTops[2]?.top).toBeGreaterThanOrEqual((rowTops[1]?.bottom ?? 0) - 0.5);
    await expect(page.locator('#items-0-marks')).toHaveValue('78.25');
    await expect(page.locator('#items-1-grade')).toHaveValue('A+');

    const add = page.getByRole('button', { name: 'Add a qualification', exact: true });
    expect((await boxOf(add)).top).toBeGreaterThanOrEqual((await boxOf(blocks.last())).bottom);
    while ((await blocks.count()) < 9) await add.click();
    await expect(blocks).toHaveCount(9);
    await expect(add).toBeVisible();
    await add.click();
    await expect(blocks).toHaveCount(10);
    await expect(add).toHaveCount(0);
    await page.getByRole('button', { name: 'Remove Qualification 3', exact: true }).click();
    await expect(blocks).toHaveCount(9);
    await expect(blocks.locator(':scope > legend')).toHaveText(
      Array.from({ length: 9 }, (_, i) => `Qualification ${String(i + 1)}`),
    );
    await expect(add).toBeVisible();
    await expect(page.locator('#items-0-marks')).toHaveValue('78.25');
    await expect(page.locator('#items-1-grade')).toHaveValue('A+');
  });

  test('TC-R1-78-17 the languages form', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await open(page, '/profile?edit=languages');
    const bengali = page.getByRole('group', { name: /^Bengali/ });
    const nepali = page.getByRole('group', { name: /^Nepali/ });
    const b = await boxOf(bengali);
    const n = await boxOf(nepali);
    near(n.top, b.top, 'same row');
    expect(b.left).toBeLessThan(n.left);
    const languagesGrid = page.locator('#languages .rb-fieldgrid');
    const gap = await px(languagesGrid, 'column-gap');
    expect(b.width + n.width + gap).toBeLessThan((await boxOf(languagesGrid)).width);
    expect(await columnsOf(languagesGrid)).toBeGreaterThanOrEqual(2);
    for (const group of [bengali, nepali]) {
      await expect(group.getByLabel('Read, write and speak', { exact: true })).toHaveCount(1);
      await expect(group.getByLabel('No', { exact: true })).toHaveCount(1);
    }
    await expect(bengali.getByLabel('Read, write and speak', { exact: true })).toBeChecked();
    await expect(nepali.getByLabel('No', { exact: true })).toBeChecked();

    await page.setViewportSize(V375);
    await open(page, '/profile?edit=languages');
    expect((await boxOf(nepali)).top).toBeGreaterThanOrEqual((await boxOf(bengali)).bottom - 0.5);
    const choices = page.locator('#languages label.rb-choice');
    await expect(choices).toHaveCount(4);
    for (let i = 0; i < 4; i += 1) {
      const box = await boxOf(choices.nth(i));
      expect(box.width, `choice ${String(i)} width`).toBeGreaterThanOrEqual(44 - 0.5);
      expect(box.height, `choice ${String(i)} height`).toBeGreaterThanOrEqual(44 - 0.5);
    }
  });

  test('TC-R1-78-18 the Aadhaar form and the remove question', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await open(page, '/profile?edit=aadhaar#personal');
    const form = page.locator('#personal form');
    await expect(form.locator('h2')).toHaveText('Personal details');
    await expect(form).toHaveAttribute('method', 'post');
    await expect(form.locator('input')).toHaveCount(1);
    const input = form.locator('#aadhaar');
    await expect(page.getByLabel('Aadhaar number (optional)')).toHaveCount(1);
    await expect(input).toHaveValue('');
    await expect(input).toHaveAttribute('inputmode', 'numeric');
    await expect(input).toHaveAttribute('autocomplete', 'off');
    const aadhaarGrid = await boxOf(grid(page, 'aadhaar'));
    expect((await cellBox(page, 'aadhaar')).width).toBeLessThan(0.4 * aadhaarGrid.width);
    const hint = page.locator('#aadhaar-hint');
    await expect(hint).toHaveText(
      '12 digits. We store it encrypted and show only the last 4 digits.',
    );
    const label = await boxOf(form.locator('label[for="aadhaar"]'));
    const hintBox = await boxOf(hint);
    expect(hintBox.top).toBeGreaterThanOrEqual(label.bottom - 0.5);
    expect((await boxOf(input)).top).toBeGreaterThanOrEqual(hintBox.bottom - 0.5);
    expect((await input.getAttribute('aria-describedby'))?.split(' ')).toContain('aadhaar-hint');

    await open(page, '/profile?edit=aadhaar&remove=1#personal');
    const removal = page.locator('#personal form');
    await expect(removal).toHaveAttribute('method', 'post');
    await expect(removal.getByText('Remove your Aadhaar number from your profile?')).toBeVisible();
    const button = removal.getByRole('button', { name: 'Remove Aadhaar number', exact: true });
    await expect(button).toHaveClass(/\brb-btn-primary\b/);
    await expect(removal.getByRole('link', { name: 'Cancel', exact: true })).toBeVisible();
    await expect(removal.locator('input')).toHaveCount(0);
  });

  test('TC-R1-78-90 the required note comes before the fields (WCAG 3.3.2)', async ({
    page,
    world,
  }) => {
    test.setTimeout(120_000);
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    for (const lang of LANGS) {
      for (const form of FORMS) {
        const at = `${lang} ${form.query}`;
        await open(page, langPath(`/profile${form.query}#${form.anchor}`, lang));
        const card = page.locator(`#${form.anchor} form`);
        const note = card.locator('.rb-profile-note');
        await expect(note, at).toHaveCount(1);
        await expect(note, at).toHaveText(t(lang, 'field.requiredNote'));
        await expect(note, at).toBeVisible();
        await expect(card.locator('.rb-profile-sec-foot .rb-profile-note'), at).toHaveCount(0);
        // In the DOM (the reading order of a screen reader) and on the screen, the note is before
        // the first field of the form, and before the submit button.
        const order = await card.evaluate((root) => {
          const noteEl = root.querySelector('.rb-profile-note');
          const first = root.querySelector('input, select, textarea, button[type="submit"]');
          if (noteEl === null || first === null) return 'missing';
          const before = Boolean(
            noteEl.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
          const above =
            noteEl.getBoundingClientRect().bottom <= first.getBoundingClientRect().top + 0.5;
          return before && above ? 'before' : 'after';
        });
        expect(order, at).toBe('before');
      }
    }
  });

  test('TC-R1-78-19 the grid columns at each width', async ({ page, world }) => {
    test.setTimeout(180_000);
    await fullA1(page, world);
    const widths = [V1280, V1200, V1199, V768, V767, V375];
    const columns = [3, 3, 2, 2, 1, 1];
    for (const lang of LANGS) {
      for (const [index, size] of widths.entries()) {
        const at = `${lang} ${String(size.width)}`;
        const wanted = columns[index] ?? 0;
        await page.setViewportSize(size);
        for (const form of ['personal', 'address']) {
          await open(page, langPath(`/profile?edit=${form}`, lang));
          if (form === 'address') {
            await expect(page.locator('#permanent-policeStationCode')).toHaveValue('TP111');
          }
          if (form === 'personal') {
            const count = await columnsOf(grid(page, 'fatherName'));
            if (lang === 'en') expect(count, at).toBe(wanted);
            else expect(count, at).toBeLessThanOrEqual(wanted);
            if (count === 1) {
              near(
                (await cellBox(page, 'fatherName')).width,
                (await boxOf(grid(page, 'fatherName'))).width,
                `${at} father width`,
              );
            }
          }
          if (lang === 'bn') {
            expect(await cutTexts(page, 'main form label, main form legend'), at).toStrictEqual([]);
          }
          if (size === V375) {
            const sizes = await page.locator('main form').evaluate((root) =>
              [...root.querySelectorAll('input, select')]
                // R1-93: the hidden inputs of a locked state are not fields.
                .filter(
                  (c) =>
                    !(c instanceof HTMLInputElement && (c.type === 'radio' || c.type === 'hidden')),
                )
                .map((c) => {
                  const box = c.getBoundingClientRect();
                  const gridBox = c.closest('.rb-fieldgrid')?.getBoundingClientRect();
                  return { id: c.id, height: box.height, width: box.width, grid: gridBox?.width };
                }),
            );
            for (const item of sizes) {
              expect(item.height, `${at} ${item.id} height`).toBeGreaterThanOrEqual(44 - 0.5);
              near(item.width, item.grid ?? -100, `${at} ${item.id} width`);
            }
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth),
              `${at} scrollWidth`,
            ).toBe(375);
            // R1-93: a locked state has no confirmation select.
            if (
              form === 'address' &&
              (await page.locator('#confirmPermanentStateCode').count()) > 0
            ) {
              const state = await boxOf(page.locator('#permanent-stateCode'));
              const confirm = await boxOf(page.locator('#confirmPermanentStateCode'));
              expect(confirm.top, at).toBeGreaterThanOrEqual(state.bottom - 0.5);
              near(confirm.left, state.left, `${at} confirm left`);
            }
          }
        }
      }
    }
  });

  test('TC-R1-78-06 the compact sizes on the read view and the forms', async ({ page, world }) => {
    await fullA1(page, world);
    const cases: readonly {
      lang: Lang;
      size: typeof V1280;
      control?: number;
      label: number;
      dd: number;
      hint: number;
      padding?: number;
    }[] = [
      { lang: 'en', size: V1280, control: 38, label: 12.5, dd: 14, hint: 11.5, padding: 14 },
      { lang: 'en', size: V375, control: 44, label: 14, dd: 16, hint: 13, padding: 12 },
      { lang: 'bn', size: V1280, label: 13.5, dd: 15, hint: 12.5 },
      { lang: 'bn', size: V375, label: 15, dd: 17, hint: 14 },
    ];
    for (const item of cases) {
      const at = `${item.lang} ${String(item.size.width)}`;
      await page.setViewportSize(item.size);
      await open(page, langPath('/profile?edit=personal', item.lang));
      if (item.control !== undefined) {
        for (const id of ['fatherName', 'gender']) {
          near(
            (await boxOf(page.locator(`#${id}`))).height,
            item.control,
            `${at} ${id} height`,
            0.5,
          );
        }
      }
      const label = page.locator('label[for="fatherName"]');
      expect(await px(label, 'font-size'), `${at} label`).toBeCloseTo(item.label, 1);
      if (item.lang === 'en' && item.size === V1280) {
        expect(await styleOf(label, 'font-weight')).toBe('600');
      }
      const formHint = page.locator('#personal form .rb-rofield').nth(0).locator('.rb-hint');
      expect(await px(formHint, 'font-size'), `${at} form hint`).toBeCloseTo(item.hint, 1);
      const outside = await page
        .locator('main form')
        .evaluate(
          (root) =>
            [...root.querySelectorAll('input, select')].filter(
              (c) => c.closest('.rb-compact') === null,
            ).length,
        );
      expect(outside, `${at} controls outside .rb-compact`).toBe(0);

      await open(page, langPath('/profile', item.lang));
      expect(await px(page.locator('#personal dd').first(), 'font-size'), `${at} dd`).toBeCloseTo(
        item.dd,
        1,
      );
      expect(
        await px(page.locator('#personal .rb-dd-sub').first(), 'font-size'),
        `${at} dd sub`,
      ).toBeCloseTo(item.hint, 1);
      if (item.padding !== undefined) {
        const boxes = page.locator('.rb-profile-card, .rb-profile-sec-head, .rb-profile-values');
        const count = await boxes.count();
        expect(count).toBeGreaterThan(0);
        for (let i = 0; i < count; i += 1) {
          for (const side of ['top', 'right', 'bottom', 'left']) {
            expect(
              await styleOf(boxes.nth(i), `padding-${side}`),
              `${at} ${String(i)} ${side}`,
            ).toBe(`${String(item.padding)}px`);
          }
        }
      }
    }
  });

  test('TC-R1-78-07 (edit) the personal form fits the first screen', async ({ page, world }) => {
    await fullA1(page, world);
    await page.setViewportSize(V1280);
    await page.goto('/profile?edit=personal#personal');
    await atTop(page, '#personal');
    const parts: Locator[] = [
      page.locator('#personal .rb-rofield').nth(0),
      page.locator('#personal .rb-rofield').nth(1),
      ...[
        'fatherName',
        'motherName',
        'gender',
        'category',
        'maritalStatus',
        'religion',
        'community',
      ].map((id) => page.locator(`#${id}`)),
      saveButton(page),
    ];
    for (const [index, part] of parts.entries()) {
      const bottom = await part.evaluate((element) => element.getBoundingClientRect().bottom);
      const height = await page.evaluate(() => window.innerHeight);
      expect(bottom, `part ${String(index)}`).toBeLessThanOrEqual(height + 0.5);
    }
    expect(await columnsOf(grid(page, 'fatherName'))).toBe(3);
  });

  test('TC-R1-78-26 field errors next to the field and in the summary', async ({ page, world }) => {
    test.setTimeout(180_000);
    await emptyA2(page, world);
    const puts = recordPuts(page);
    // R1-93: the empty profile has no state of permanent residence: its select is the 1st error.
    const ids = [
      'permanentStateCode',
      'fatherName',
      'motherName',
      'gender',
      'category',
      'maritalStatus',
    ];
    for (const lang of LANGS) {
      for (const size of [V1280, V375]) {
        const at = `${lang} ${String(size.width)}`;
        await page.setViewportSize(size);
        await open(page, langPath('/profile?edit=personal', lang));
        const before = size === V1280 ? await cellBoxes(grid(page, 'fatherName')) : undefined;
        await saveButton(page, lang).click();
        const summary = page.locator('main [role="alert"]');
        await expect(summary, at).toHaveCount(1);
        expect(puts, at).toHaveLength(0);
        expect(
          await summary.evaluate((box) => box.closest('.rb-profile-sec-body') !== null),
          at,
        ).toBe(true);
        expect(
          await summary.evaluate((box) => {
            const father = document.getElementById('fatherName');
            return (
              father !== null &&
              (box.compareDocumentPosition(father) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
            );
          }),
          at,
        ).toBe(true);
        await expect(summary, at).toBeFocused();
        await expect(summary.locator('h2'), at).toHaveText(
          t(lang, 'errsum.many', { n: formatNumber(6, lang) }),
        );
        const texts = ids.map((id) => t(lang, `profile.error.${id}.required` as MessageKey));
        const links = summary.locator('a');
        await expect(links, at).toHaveText(texts);
        for (const [index, id] of ids.entries()) {
          await expect(links.nth(index), at).toHaveAttribute('href', `#${id}`);
          const error = page.locator(`#${id}-error`);
          await expect(error, `${at} ${id}`).toHaveText(texts[index] ?? '');
          expect(
            await cell(page, id).evaluate(
              (root, errorId) => root.contains(document.getElementById(errorId)),
              `${id}-error`,
            ),
            `${at} ${id} in its cell`,
          ).toBe(true);
          expect(
            await page.evaluate((field) => {
              const c = document.getElementById(field);
              const e = document.getElementById(`${field}-error`);
              return (
                c !== null &&
                e !== null &&
                (c.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
              );
            }, id),
            `${at} ${id} error after the control`,
          ).toBe(true);
          const field = page.locator(`#${id}`);
          await expect(field).toHaveAttribute('aria-invalid', 'true');
          expect((await field.getAttribute('aria-describedby'))?.split(' ')).toContain(
            `${id}-error`,
          );
        }
        for (const [index, id] of ids.entries()) {
          await links.nth(index).click();
          await expect(page.locator(`#${id}`), `${at} focus ${id}`).toBeFocused();
        }
        if (before !== undefined) {
          const after = await cellBoxes(grid(page, 'fatherName'));
          for (const [index, box] of after.entries()) {
            near(box.left, before[index]?.left ?? -100, `${at} cell ${String(index)} left`);
            near(box.width, before[index]?.width ?? -100, `${at} cell ${String(index)} width`);
          }
        }
        // The required note of the form card is not an error code: it is left out.
        const text = (await page.locator('main').innerText()).replace(
          t(lang, 'field.requiredNote'),
          '',
        );
        for (const word of ['required', 'value_not_allowed', '422', 'profile_invalid']) {
          expect(text, `${at} ${word}`).not.toContain(word);
        }
        expect(text, at).not.toMatch(/\bat \S*[/\\]\S+/);
      }
    }
  });

  test('TC-R1-78-31 Rajbansi only with SC: the error shows on Community', async ({
    page,
    world,
  }) => {
    test.setTimeout(240_000);
    for (const lang of LANGS) {
      for (const size of [V1280, V375]) {
        const at = `${lang} ${String(size.width)}`;
        await world.reset();
        const account = await fullA1(page, world);
        const puts = recordPuts(page);
        await page.setViewportSize(size);
        const message = t(lang, 'profile.error.community.community_category');
        if (lang === 'en') {
          expect(message).toBe(
            'Rajbansi is allowed only with the category Scheduled Caste (SC). Clear the community, or select SC.',
          );
        }
        const refused = async (): Promise<void> => {
          await saveButton(page, lang).click();
          const error = page.locator('#community-error');
          await expect(error, at).toHaveText(message);
          expect(
            await cell(page, 'community').evaluate((root) =>
              root.contains(document.getElementById('community-error')),
            ),
            at,
          ).toBe(true);
          expect(
            (await page.locator('#community').getAttribute('aria-describedby'))?.split(' '),
          ).toContain('community-error');
          const links = page.locator('main [role="alert"] a');
          await expect(links, at).toHaveText([message]);
          await links.click();
          await expect(page.locator('#community'), at).toBeFocused();
        };

        // (1) Rajbansi with OBC.
        await open(page, langPath('/profile?edit=personal', lang));
        await page.locator('#community').selectOption('rajbansi');
        await refused();
        expect(puts, at).toHaveLength(0);
        expect((await world.profileRow(account.id))?.category, at).toBe('OBC');

        // (2) Rajbansi with SC.
        await page.locator('#category').selectOption('SC');
        expect(await saveAndWait(page, PERSONAL_PUT, lang), at).toBe(200);
        await expect(page).toHaveURL(
          `${ORIGIN}${langPath('/profile', lang)}?saved=personal#personal`,
        );
        await expect(rowValue(page, 'personal', t(lang, 'profile.field.community')), at).toHaveText(
          'Rajbansi',
        );
        await expect(rowValue(page, 'personal', t(lang, 'frame.category')), at).toHaveText(
          t(lang, 'profile.category.SC'),
        );

        // (3) Rajbansi with UR.
        await open(page, langPath('/profile?edit=personal', lang));
        await page.locator('#category').selectOption('UR');
        await refused();
        expect(puts, at).toHaveLength(1);
        expect((await world.profileRow(account.id))?.category, at).toBe('SC');
      }
    }
  });

  test('TC-R1-78-34 the state confirmation: the mismatch error next to the select', async ({
    page,
    world,
  }) => {
    test.setTimeout(180_000);
    for (const size of [V1280, V375]) {
      const at = String(size.width);
      await world.reset();
      // R1-93: a profile with no address and no state of residence (the address form then asks the
      // state and its confirmation; a saved state is locked and has no confirmation select).
      await emptyA2(page, world);
      const puts = recordPuts(page);
      await page.setViewportSize(size);
      await open(page, '/profile?edit=address');
      await page.locator('#permanent-stateCode').selectOption({ label: 'West Bengal' });
      const confirm = page.locator('#confirmPermanentStateCode');
      await expect(confirm).toHaveValue('');
      await confirm.selectOption({ label: 'Assam' });
      await saveButton(page).click();
      const error = page.locator('#confirmPermanentStateCode-error');
      await expect(error, at).toHaveText(
        'Select the same state as your state of permanent residence',
      );
      expect(
        await cell(page, 'confirmPermanentStateCode').evaluate((root) =>
          root.contains(document.getElementById('confirmPermanentStateCode-error')),
        ),
        at,
      ).toBe(true);
      expect(puts, at).toHaveLength(0);
      if (size === V1280) {
        await sameRow(page, 'permanent-stateCode', 'confirmPermanentStateCode');
        expect((await boxOf(error)).top).toBeGreaterThanOrEqual(
          (await boxOf(confirm)).bottom - 0.5,
        );
      }
      await confirm.selectOption({ label: 'West Bengal' });
      await saveButton(page).click();
      await expect(error, at).toHaveCount(0);
      expect(puts, at).toHaveLength(0);
    }
  });
});
