// The accessibility of the legacy fields of the profile (R1-61): axe on 4 states (TC-R1-61-108),
// the keyboard (TC-R1-61-109), the phone widths with the large text (TC-R1-61-110) and the Bengali
// page (TC-R1-61-111).
import { findReflowProblems } from '@prb/ui/testing';
import type { Locator, Page } from '@playwright/test';
import { axeViolations, setDisplayCookies, V320, V390 } from '../helpers';
import { COMMUNITY_NAMES, RELIGION_NAMES, bn, codePoints, en } from './legacy-texts';
import { rowValue } from './page-helpers';
import { A1, ORIGIN } from './world';
import { expect, test } from './fixtures';

type Lang = 'en' | 'bn';

function text(lang: Lang, key: string): string {
  return lang === 'en' ? en(key) : bn(key);
}

function prefix(lang: Lang): string {
  return lang === 'en' ? '' : '/bn';
}

function save(page: Page, lang: Lang): Locator {
  return page.getByRole('button', { name: text(lang, 'profile.save'), exact: true });
}

// Each input with an error has an aria-describedby that names the element of its error text, and
// each select has a visible label.
async function expectLinked(page: Page, ids: readonly string[], label: string): Promise<void> {
  for (const id of ids) {
    const field = page.locator(`#${id}`);
    await expect(field, `${label} ${id}`).toHaveAttribute('aria-invalid', 'true');
    const described = (await field.getAttribute('aria-describedby')) ?? '';
    expect(described.split(' '), `${label} ${id}`).toContain(`${id}-error`);
    await expect(page.locator(`[id="${id}-error"]`), `${label} ${id}`).not.toHaveText('');
  }
}

async function expectLabelled(page: Page, label: string): Promise<void> {
  const selects = await page.locator('main form select').all();
  expect(selects.length, label).toBeGreaterThan(0);
  for (const select of selects) {
    const id = (await select.getAttribute('id')) ?? '';
    const caption = page.locator(`label[for="${id}"]`);
    await expect(caption, `${label} ${id}`).toBeVisible();
    await expect(caption, `${label} ${id}`).not.toHaveText('');
  }
}

// The personal form with the husband and the religion-other fields open and 1 error (the text of
// the other religion is empty).
async function personalWithError(page: Page, lang: Lang): Promise<void> {
  await page.goto(`${prefix(lang)}/profile?edit=personal`);
  await page.locator('#maritalStatus').selectOption('married');
  await expect(page.locator('#husbandName')).toBeVisible();
  await page.locator('#religion').selectOption('other');
  await expect(page.locator('#religionOther')).toBeVisible();
  await save(page, lang).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
  await expect(page.getByRole('main').getByRole('alert').getByRole('link')).toHaveCount(1);
  await expectLinked(page, ['religionOther'], 'personal');
}

// The address form with 1 error (no PIN code). R1-93: the saved state is locked, so the form has
// no confirmation select.
async function addressWithMismatch(page: Page, lang: Lang): Promise<void> {
  await page.goto(`${prefix(lang)}/profile?edit=address`);
  await expect(page.locator('#permanent-stateCode')).toBeVisible();
  await expect(page.locator('#confirmPermanentStateCode')).toHaveCount(0);
  await page.locator('#permanent-pinCode').fill('');
  await save(page, lang).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
  await expect(page.getByRole('main').getByRole('alert').getByRole('link')).toHaveCount(1);
  await expectLinked(page, ['permanent-pinCode'], 'address');
}

// The education form with 1 error (the marks of the first qualification are over 100).
async function educationWithError(page: Page, lang: Lang): Promise<void> {
  await page.goto(`${prefix(lang)}/profile?edit=education`);
  await page.locator('#items-0-marks').fill('100.01');
  await page.locator('#items-1-grade').fill('A+');
  await save(page, lang).click();
  await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
  await expect(page.getByRole('main').getByRole('alert').getByRole('link')).toHaveCount(1);
  await expectLinked(page, ['items-0-marks'], 'education');
}

test.describe('the accessibility of the legacy fields', () => {
  test('TC-R1-61-108 axe on the profile with the legacy fields', async ({
    page,
    context,
    world,
  }) => {
    test.setTimeout(300_000);
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);
    await page.setViewportSize({ width: 1280, height: 800 });

    for (const theme of ['light', 'contrast'] as const) {
      await setDisplayCookies(context, { theme }, ORIGIN);
      for (const lang of ['en', 'bn'] as const) {
        const where = `${theme} ${lang}`;
        // The profile page with the notices of rule D5.
        await page.goto(`${prefix(lang)}/profile`);
        await page.waitForLoadState('networkidle');
        await expect(page.getByText(text(lang, 'profile.pending.personal'))).toBeVisible();
        await expect(page.getByText(text(lang, 'profile.pending.education'))).toBeVisible();
        expect.soft(await axeViolations(page), `${where} profile`).toEqual([]);

        await personalWithError(page, lang);
        await expectLabelled(page, `${where} personal`);
        expect.soft(await axeViolations(page), `${where} personal`).toEqual([]);

        await addressWithMismatch(page, lang);
        await expectLabelled(page, `${where} address`);
        expect.soft(await axeViolations(page), `${where} address`).toEqual([]);

        await educationWithError(page, lang);
        expect.soft(await axeViolations(page), `${where} education`).toEqual([]);
      }
    }

    // The conditional husband's name is linked to its error text by aria-describedby.
    await page.goto('/profile?edit=personal');
    await page.locator('#maritalStatus').selectOption('married');
    await page.locator('#husbandName').fill('123');
    await page.locator('#religion').selectOption('hinduism');
    await save(page, 'en').click();
    await expect(page.getByRole('main').getByRole('alert')).toBeFocused();
    await expectLinked(page, ['husbandName'], 'personal');
  });

  test('TC-R1-61-109 the keyboard only', async ({ page, world }) => {
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);
    await page.goto('/profile?edit=personal');

    const status = page.locator('#maritalStatus');
    const husband = page.locator('#husbandName');
    const religion = page.locator('#religion');
    const other = page.locator('#religionOther');
    await page.locator('#category').focus();
    await page.keyboard.press('Tab');
    await expect(status).toBeFocused();
    await expect(husband).toHaveCount(0);

    // Married with the arrow keys: the focus stays on the select; the next Tab goes to the new field.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(status).toHaveValue('married');
    await expect(status).toBeFocused();
    await expect(husband).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(husband).toBeFocused();

    // Others: 8 steps down the list; the next Tab goes to the text of the religion.
    await page.keyboard.press('Tab');
    await expect(religion).toBeFocused();
    for (let step = 0; step < 8; step += 1) await page.keyboard.press('ArrowDown');
    await expect(religion).toHaveValue('other');
    await expect(religion).toBeFocused();
    await expect(other).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(other).toBeFocused();

    // Enter on Save with an error: the focus goes to the summary; its link moves it to the field.
    const button = save(page, 'en');
    await button.focus();
    await page.keyboard.press('Enter');
    const summary = page.getByRole('main').getByRole('alert');
    await expect(summary).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(summary.getByRole('link')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(other).toBeFocused();

    // No keyboard trap: the focus moves on with Tab and back with Shift+Tab.
    await page.keyboard.press('Tab');
    await expect(other).not.toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(other).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(religion).toBeFocused();
  });

  test('TC-R1-61-110 the phone widths and the large text', async ({ page, context, world }) => {
    test.setTimeout(240_000);
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);

    const forms = ['personal', 'address', 'education'] as const;
    for (const size of [undefined, '120'] as const) {
      await setDisplayCookies(
        context,
        { theme: 'light', ...(size === undefined ? {} : { size }) },
        ORIGIN,
      );
      for (const viewport of [V390, V320]) {
        await page.setViewportSize(viewport);
        for (const lang of ['en', 'bn'] as const) {
          for (const form of forms) {
            const where = `${String(viewport.width)} ${lang} ${size ?? '100'} ${form}`;
            await page.goto(`${prefix(lang)}/profile?edit=${form}`);
            await page.waitForLoadState('networkidle');
            if (form === 'personal') {
              await page.locator('#maritalStatus').selectOption('married');
              await page.locator('#religion').selectOption('other');
            }
            if (form === 'address') {
              // R1-93: the locked state is a read-only value.
              await expect(page.locator('#permanent-stateCode')).toBeVisible();
            }
            const metrics = await page.evaluate(() => ({
              scrollWidth: document.documentElement.scrollWidth,
              clientWidth: document.documentElement.clientWidth,
            }));
            expect(metrics.scrollWidth, `${where} scrollWidth`).toBeLessThanOrEqual(
              metrics.clientWidth,
            );
            expect(await page.evaluate(findReflowProblems, viewport.width), where).toEqual([]);
            // Each select and input is 44 px high or more.
            const fields = page.locator(
              'main form select, main form input:not([type="radio"]):not([type="checkbox"]):not([type="hidden"])',
            );
            for (const field of await fields.all()) {
              const box = await field.boundingBox();
              const id = await field.getAttribute('id');
              expect(box, `${where} ${String(id)}`).not.toBeNull();
              expect(box?.height ?? 0, `${where} ${String(id)}`).toBeGreaterThanOrEqual(44);
            }
            // Each button and link target is 44 x 44 px or more.
            for (const target of await page.locator('main form button, main form a').all()) {
              const box = await target.boundingBox();
              const name = (await target.textContent())?.trim() ?? '';
              expect(box?.height ?? 0, `${where} ${name}`).toBeGreaterThanOrEqual(44);
              expect(box?.width ?? 0, `${where} ${name}`).toBeGreaterThanOrEqual(44);
            }
            // No label is cut.
            for (const label of await page.locator('main form label').all()) {
              const cut = await label.evaluate((el) => el.scrollWidth > el.clientWidth);
              expect(cut, `${where} label ${(await label.textContent()) ?? ''}`).toBe(false);
            }
            // R1-93: a locked state has no confirmation select.
            if (
              form === 'address' &&
              (await page.locator('#confirmPermanentStateCode').count()) > 0
            ) {
              // The confirmation select goes under the state select.
              const state = await page.locator('#permanent-stateCode').boundingBox();
              const confirm = await page.locator('#confirmPermanentStateCode').boundingBox();
              expect(state, where).not.toBeNull();
              expect(confirm, where).not.toBeNull();
              expect(confirm?.y ?? 0, where).toBeGreaterThan(
                (state?.y ?? 0) + (state?.height ?? 0),
              );
              expect(Math.abs((confirm?.x ?? 1000) - (state?.x ?? 0)), where).toBeLessThan(2);
            }
          }
        }
      }
    }
  });

  test('TC-R1-61-111 the Bengali page', async ({ page, world }) => {
    const account = await world.seedAccount(A1);
    await world.seedFull(account.id, { husbandName: 'রাহুল দাস', community: 'garwali' });
    await world.logIn(page, A1);
    await page.setViewportSize({ width: 1280, height: 800 });

    // The read view.
    await page.goto('/bn/profile');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    const labels = await page.locator('#personal dt').allTextContents();
    for (const key of [
      'profile.field.maritalStatus',
      'profile.field.husbandName',
      'profile.field.religion',
      'profile.field.community',
    ]) {
      expect(labels, key).toContain(bn(key));
    }
    const husband = rowValue(page, 'personal', bn('profile.field.husbandName'));
    await expect(husband).toHaveText('রাহুল দাস'.normalize('NFC'));
    expect(codePoints((await husband.textContent()) ?? '')).toEqual(
      codePoints('রাহুল দাস'.normalize('NFC')),
    );
    // The name of the religion is the English name, with the attribute lang="en".
    await expect(
      rowValue(page, 'personal', bn('profile.field.religion')).locator('[lang="en"]'),
    ).toHaveText('Hinduism');
    // The name of the community is English too, with the attribute lang="en".
    await expect(
      rowValue(page, 'personal', bn('profile.field.community')).locator('[lang="en"]'),
    ).toHaveText('Garwali');

    // The personal form: the Bengali labels, the English names of the options with lang="en".
    await page.goto('/bn/profile?edit=personal');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    for (const [id, key] of [
      ['maritalStatus', 'profile.field.maritalStatus'],
      ['husbandName', 'profile.field.husbandName'],
      ['religion', 'profile.field.religion'],
      ['community', 'profile.field.community'],
    ] as const) {
      await expect(page.locator(`label[for="${id}"]`), id).toContainText(bn(key));
    }
    for (const [id, names] of [
      ['religion', RELIGION_NAMES],
      ['community', COMMUNITY_NAMES],
    ] as const) {
      const options = page.locator(`#${id} option`);
      await expect(options).toHaveCount(names.length + 1);
      // The first option is the Bengali "Select ...": it has no lang of its own.
      await expect(options.first()).not.toHaveAttribute('lang', /.*/);
      for (const [index, name] of names.entries()) {
        await expect(options.nth(index + 1), name).toHaveText(name);
        await expect(options.nth(index + 1), name).toHaveAttribute('lang', 'en');
      }
    }
    await expect(page.locator('#husbandName')).toHaveValue('রাহুল দাস'.normalize('NFC'));
  });
});
