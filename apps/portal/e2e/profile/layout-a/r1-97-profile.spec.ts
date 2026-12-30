// The condensed profile (R1-97 Task C1): the count in the page head, the current section of the
// section list, the values in 3 columns on a wide screen (TC-R1-97-60), the locked state and the
// categories (TC-R1-97-61), and the errors, the saved text and the conflict in the condensed form
// (TC-R1-97-62). The height of the page is in ../r1-97-heights.spec.ts. The test data is synthetic.
import { t, type MessageKey } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { V375 } from '../../helpers';
import { expect, test } from '../fixtures';
import { rowValue } from '../page-helpers';
import { A2, ADDR1, ADDR3, PERS1, addressBody } from '../world';
import { boxOf, columnsOf, cutTexts, fullA1, langPath, loaded, oldA1 } from './world-a';

const V1366 = { width: 1366, height: 768 };
const LANGS = ['en', 'bn'] as const;
type Lang = (typeof LANGS)[number];
const SECTIONS: Readonly<Record<string, MessageKey>> = {
  personal: 'profile.section.personal',
  contact: 'profile.section.contact',
  address: 'profile.section.address',
  education: 'profile.section.education',
  languages: 'shell.language',
};
const DIGITS = { en: ['0', '1', '2', '3', '4', '5'], bn: ['০', '১', '২', '৩', '৪', '৫'] } as const;

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await loaded(page);
}

function count(lang: Lang, n: number): string {
  return t(lang, 'profile.sectionsComplete', { n: DIGITS[lang][n] ?? '' });
}

/** The page head has the count, the list has the current section and a tick for each complete one. */
async function expectHead(page: Page, lang: Lang, complete: readonly string[]): Promise<void> {
  const head = page.locator('main .rb-inner-head');
  await expect(head.getByRole('heading', { level: 1 })).toHaveText(t(lang, 'profile.title'));
  await expect(head.locator('.rb-badge')).toBeVisible();
  await expect(head.locator('.rb-badge')).toHaveText(count(lang, complete.length));
  const nav = page.getByRole('navigation', { name: t(lang, 'profile.sectionsNav') });
  await expect(nav.getByRole('link')).toHaveCount(5);
  await expect(nav.locator('a[aria-current]')).toHaveCount(1);
  await expect(nav.locator('a[aria-current="true"]')).toHaveAttribute('href', '#personal');
  for (const [id, key] of Object.entries(SECTIONS)) {
    const done = complete.includes(id);
    const link = nav.locator(`a[href="#${id}"]`);
    await expect(link.locator('svg'), `${lang} ${id}`).toHaveCount(done ? 1 : 0);
    await expect(link, `${lang} ${id}`).toHaveText(
      done ? `${t(lang, key)} (${t(lang, 'profile.complete')})` : t(lang, key),
    );
  }
}

test('TC-R1-97-60 the condensed profile with 5 complete sections', async ({ page, world }) => {
  await fullA1(page, world);
  for (const lang of LANGS) {
    for (const viewport of [V1366, V375]) {
      const label = `${lang} ${String(viewport.width)}`;
      const wide = viewport === V1366;
      await page.setViewportSize(viewport);
      await open(page, langPath('/profile', lang));
      await expectHead(page, lang, Object.keys(SECTIONS));

      // Each part of before is there: the strip, the 5 cards, Edit, the Aadhaar row, the 2 links.
      const strip = page.locator('main .rb-profile-card');
      await expect(strip.getByRole('progressbar', { name: count(lang, 5) })).toHaveCount(1);
      await expect(strip).toContainText(t(lang, 'profile.canApply'));
      await expect(strip).toContainText(t(lang, 'profile.mobileVerified'));
      const cards = page.locator('main section.rb-profile-sec');
      await expect(cards).toHaveCount(5);
      for (const [id, key] of Object.entries(SECTIONS)) {
        const card = page.locator(`#${id}`);
        await expect(card.getByRole('heading', { level: 2 })).toHaveText(t(lang, key));
        const edit = card.locator('.rb-profile-sec-head a');
        await expect(edit, `${label} ${id}`).toHaveCount(id === 'contact' ? 0 : 1);
        // A card with 2 values has 2 of the 3 columns.
        const values = await card.locator('.rb-review-row').count();
        const columns = wide ? Math.min(3, values) : 1;
        expect(await columnsOf(card.locator('dl')), `${label} ${id}`).toBe(columns);
      }
      const aadhaar = rowValue(page, 'personal', t(lang, 'profile.field.aadhaar'));
      await expect(aadhaar).toContainText('2346');
      await expect(aadhaar.getByRole('link')).toHaveCount(2);
      await expect(page.locator('#contact .rb-profile-sec-foot a')).toHaveCount(2);

      const nav = await boxOf(page.locator('main nav.rb-secnav'));
      const main = await boxOf(page.locator('main .rb-profile-main'));
      if (wide) {
        expect(nav.width, label).toBeLessThanOrEqual(240);
        expect(nav.right, label).toBeLessThanOrEqual(main.left);
      } else {
        expect(nav.bottom, label).toBeLessThanOrEqual(main.top);
      }
      expect(await cutTexts(page, 'main h1, main .rb-badge, main dt, main dd, main nav a')).toEqual(
        [],
      );
    }
  }
});

test('TC-R1-97-60 the current section has the orange fill and follows the link', async ({
  page,
  world,
}) => {
  await fullA1(page, world);
  await page.setViewportSize(V1366);
  await open(page, '/profile');
  const nav = page.locator('main nav.rb-secnav');
  const current = nav.locator('a[aria-current="true"]');
  const colours = (link: Locator) =>
    link.evaluate((element) => {
      const probe = document.createElement('span');
      element.append(probe);
      const read = (value: string) => {
        probe.style.setProperty('color', value);
        return getComputedStyle(probe).color;
      };
      const tokens = [read('var(--primary)'), read('var(--on-primary)')];
      probe.remove();
      const style = getComputedStyle(element);
      return { tokens, own: [style.backgroundColor, style.color] };
    });
  const fill = await colours(current);
  expect(fill.own).toEqual(fill.tokens);

  await nav.locator('a[href="#education"]').click();
  await expect(current).toHaveCount(1);
  await expect(current).toHaveAttribute('href', '#education');
  // Back in the browser: the list follows the address.
  await page.goBack();
  await expect(current).toHaveAttribute('href', '#personal');

  // The form of a section, and its section after the save.
  await page.goto('/profile?edit=address#address');
  await loaded(page);
  await expect(current).toHaveAttribute('href', '#address');
  await page.locator('main').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Address saved.');
  await expect(current).toHaveAttribute('href', '#address');
});

test('TC-R1-97-60 a profile with fewer complete sections', async ({ page, world }) => {
  await oldA1(page, world);
  await page.setViewportSize(V1366);
  for (const lang of LANGS) {
    await open(page, langPath('/profile', lang));
    const complete = await page
      .locator('main .rb-profile-meter progress')
      .evaluate((element: HTMLProgressElement) => element.value);
    expect(complete).toBe(4);
    // R1-153: the marks are optional, so the old education is complete.
    await expectHead(page, lang, ['contact', 'address', 'education', 'languages']);
    await expect(page.locator('main .rb-inner-head .rb-badge svg')).toHaveCount(0);
  }
});

test('TC-R1-97-61 the locked state and the categories', async ({ page, world }) => {
  const account = await fullA1(page, world, { category: 'EWS' });
  const locked = t('en', 'profile.hint.stateLocked');
  for (const [category, text] of [
    ['EWS', 'Economically Weaker Sections (EWS)'],
    ['OBC', 'Other Backward Classes (OBC)'],
  ] as const) {
    if (category === 'OBC') await world.seedFull(account.id, { category });
    await open(page, '/profile');
    await expect(rowValue(page, 'personal', 'Category')).toHaveText(text);
    await expect(rowValue(page, 'personal', 'State of permanent residence')).toHaveText(
      'West Bengal',
    );
  }

  await open(page, '/profile?edit=personal');
  const personal = page.locator('#personal form');
  const state = personal.getByRole('group', { name: 'State of permanent residence', exact: true });
  await expect(state).toContainText('West Bengal');
  await expect(state).toContainText(locked);
  await expect(personal.locator('[name*="tateCode"]')).toHaveCount(0);
  // The present 5 categories: OBC is 1 of them.
  await expect(personal.locator('#category option:not([value=""])')).toHaveText([
    'Unreserved (UR)',
    'Scheduled Caste (SC)',
    'Scheduled Tribe (ST)',
    'Other Backward Classes (OBC)',
    'Economically Weaker Sections (EWS)',
  ]);

  await open(page, '/profile?edit=address');
  const address = page.getByRole('group', { name: 'Permanent address' });
  const same = address.getByRole('group', { name: 'State', exact: true });
  await expect(same).toContainText('West Bengal');
  await expect(same).toContainText(locked);
  await expect(address.getByRole('combobox', { name: /state/i })).toHaveCount(0);

  const before = await world.profileRow(account.id);
  const version = Number(before?.version);
  const refused = await world.api(page).put('address', { version, ...addressBody(ADDR3) });
  expect(refused.status()).toBe(422);
  expect(await refused.text()).toContain('state_locked');
  expect(await world.profileRow(account.id)).toEqual(before);
});

test('TC-R1-97-61 a UR candidate of another state', async ({ page, world }) => {
  const account = await world.seedAccount(A2);
  await world.logIn(page, A2);
  const api = world.api(page);
  const personal = {
    ...PERS1,
    category: 'UR',
    permanentStateCode: ADDR3.stateCode,
    confirmPermanentStateCode: ADDR3.stateCode,
  };
  expect((await api.put('personal', { version: 0, ...personal })).status()).toBe(200);
  expect((await api.put('address', { version: 1, ...addressBody(ADDR3) })).status()).toBe(200);

  await open(page, '/profile');
  await expect(rowValue(page, 'personal', 'Category')).toHaveText('Unreserved (UR)');
  await expect(rowValue(page, 'personal', 'State of permanent residence')).toHaveText('Assam');
  await open(page, '/profile?edit=personal');
  const form = page.locator('#personal form');
  for (const [name, value] of [
    ['State of permanent residence', 'Assam'],
    ['Category', 'Unreserved (UR)'],
  ] as const) {
    await expect(form.getByRole('group', { name, exact: true })).toContainText(value);
    await expect(form.getByRole('combobox', { name })).toHaveCount(0);
  }

  const before = await world.profileRow(account.id);
  for (const [section, body] of [
    ['address', addressBody(ADDR1)],
    ['personal', { ...PERS1, category: 'SC' }],
  ] as const) {
    expect((await api.put(section, { version: 2, ...body })).status(), section).toBe(422);
  }
  expect(await world.profileRow(account.id)).toEqual(before);
});

/** Each label is above its field, and no cell of the form is over another cell. */
async function expectGrid(form: Locator, label: string): Promise<void> {
  const problems = await form.evaluate((element) => {
    const found: string[] = [];
    for (const field of element.querySelectorAll<HTMLElement>('.rb-fieldgrid :is(input, select)')) {
      const name = element.querySelector(`label[for="${field.id}"]`);
      if (name === null || field.getClientRects().length === 0) continue;
      if (name.getBoundingClientRect().bottom > field.getBoundingClientRect().top + 0.5) {
        found.push(`${field.id}: the label is not above the field`);
      }
    }
    for (const grid of element.querySelectorAll('.rb-fieldgrid')) {
      const cells = [...grid.children].filter((cell) => cell.getClientRects().length > 0);
      const boxes = cells.map((cell) => cell.getBoundingClientRect());
      for (const [index, cell] of cells.entries()) {
        const box = boxes[index];
        if (box === undefined) continue;
        for (const inner of cell.querySelectorAll('p, label, input, select')) {
          const own = inner.getBoundingClientRect();
          if (own.width === 0) continue;
          if (own.bottom > box.bottom + 0.5 || own.right > box.right + 0.5) {
            found.push(`cell ${String(index)}: a part is outside its cell`);
          }
        }
        for (const other of boxes.slice(index + 1)) {
          const over =
            box.left < other.right - 0.5 &&
            other.left < box.right - 0.5 &&
            box.top < other.bottom - 0.5 &&
            other.top < box.bottom - 0.5;
          if (over) found.push(`cell ${String(index)}: it is over another cell`);
        }
      }
    }
    return found;
  });
  expect(problems, label).toEqual([]);
}

test('TC-R1-97-62 an error, the saved text and a conflict in the condensed form', async ({
  page,
  context,
  world,
}) => {
  const account = await fullA1(page, world);
  await page.setViewportSize(V1366);
  await open(page, '/profile?edit=personal');
  const form = page.locator('#personal form');
  const father = form.locator('#fatherName');
  const save = form.getByRole('button', { name: 'Save', exact: true });
  await expectGrid(form, 'no error');

  // A long error text under a field in the grid, on a desktop and on a phone.
  for (const [value, key] of [
    ['', 'profile.error.fatherName.required'],
    ['SUBRATA 9', 'profile.error.fatherName.name_invalid'],
  ] as const) {
    await father.fill(value);
    await save.click();
    const summary = form.getByRole('alert').filter({ has: page.getByRole('heading') });
    await expect(summary).toBeFocused();
    await expect(summary.getByRole('link')).toHaveText([t('en', key)]);
    await expect(father).toHaveAttribute('aria-invalid', 'true');
    await expect(form.locator('#fatherName-error')).toHaveText(t('en', key));
    for (const viewport of [V375, V1366]) {
      await page.setViewportSize(viewport);
      await expectGrid(form, `${key} ${String(viewport.width)}`);
    }
    await summary.getByRole('link').click();
    await expect(father).toBeFocused();
  }

  const second = await context.newPage();
  await open(second, '/profile?edit=personal');
  await father.fill('SUBRATA KUMAR MONDAL');
  await save.click();
  await expect(page.getByRole('status')).toHaveText('Personal details saved.');
  await expect(rowValue(page, 'personal', "Father's name")).toHaveText('SUBRATA KUMAR MONDAL');

  await second.locator('#fatherName').fill('SUBRATA DAS');
  await second.locator('#personal form').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(second.locator('main').getByRole('alert')).toHaveText(t('en', 'profile.conflict'));
  await expect(second.locator('#fatherName')).toHaveValue('SUBRATA DAS');
  expect((await world.profileRow(account.id))?.father_name).toBe('SUBRATA KUMAR MONDAL');
});
