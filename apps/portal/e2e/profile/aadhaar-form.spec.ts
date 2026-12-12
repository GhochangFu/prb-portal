// The Aadhaar form of the profile: change and remove; the page shows only the last 4 digits and
// never gets the full number back (TC-R1-12-71).
import type { Locator, Page } from '@playwright/test';
import { recordBodies, recordRequests, rowValue } from './page-helpers';
import { A1, AA1, ORIGIN, PERS1, spaced } from './world';
import { expect, test } from './fixtures';

const LABEL = 'Aadhaar number (optional)';
const INVALID = 'Enter a valid 12-digit Aadhaar number';
const SECRETS = [AA1, spaced(AA1)];

// Each value of localStorage and sessionStorage of the page.
function storageValues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const values: string[] = [];
    for (const storage of [window.localStorage, window.sessionStorage]) {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key !== null) values.push(key, storage.getItem(key) ?? '');
      }
    }
    return values;
  });
}

function expectNoSecret(texts: readonly string[], where: string): void {
  for (const [index, text] of texts.entries()) {
    for (const secret of SECRETS) {
      expect(text.includes(secret), `${where} ${String(index)} contains ${secret}`).toBe(false);
    }
  }
}

// The texts that aria-describedby of the field names.
async function describedTexts(page: Page, field: Locator): Promise<string[]> {
  const ids = (await field.getAttribute('aria-describedby')) ?? '';
  const texts: string[] = [];
  for (const id of ids.split(' ').filter((item) => item !== '')) {
    texts.push((await page.locator(`[id="${id}"]`).textContent()) ?? '');
  }
  return texts;
}

test.describe('the Aadhaar form', () => {
  test('TC-R1-12-71 the browser never gets the full Aadhaar number back', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    const recorder = recordBodies(page);
    const requests = recordRequests(page);
    await page.goto('/profile');
    const aadhaarRow = rowValue(page, 'personal', LABEL);
    await expect(aadhaarRow).toContainText('Not given');

    // (a) A wrong check digit: the browser check refuses it, and no request goes out.
    await page.getByRole('link', { name: `Change ${LABEL}`, exact: true }).click();
    await expect(page).toHaveURL(/\?edit=aadhaar#personal$/);
    const field = page.getByLabel(LABEL, { exact: true });
    await field.fill('2341 2341 2347');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(await describedTexts(page, field)).toContain(INVALID);
    await expect(page.locator('.rb-field-error').getByText(INVALID, { exact: true })).toBeVisible();
    expect(requests.filter((request) => request.method === 'PUT')).toEqual([]);
    expectNoSecret(await storageValues(page), 'storage');

    // (b) A valid number: the read view shows only the last 4 digits.
    await expect(field).toHaveAttribute('inputmode', 'numeric');
    await expect(field).toHaveAttribute('autocomplete', 'off');
    await field.fill(spaced(AA1));
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Aadhaar number saved.');
    await expect(aadhaarRow).toContainText('XXXX XXXX 2346');
    expect(requests.filter((request) => request.method === 'PUT')).toEqual([
      { method: 'PUT', path: '/candidate/v1/profile/aadhaar' },
    ]);
    expectNoSecret([await page.content()], 'HTML after the save');
    expectNoSecret(await storageValues(page), 'storage');

    // (c) The form again: the input is empty (the page never has the full number).
    await page.getByRole('link', { name: `Change ${LABEL}`, exact: true }).click();
    await expect(page).toHaveURL(/\?edit=aadhaar#personal$/);
    await expect(field).toHaveValue('');
    expectNoSecret([await page.content()], 'HTML of the form');

    // (d) Remove, then confirm.
    await page.getByRole('link', { name: 'Cancel', exact: true }).click();
    await page.getByRole('link', { name: `Remove ${LABEL}`, exact: true }).click();
    await expect(page).toHaveURL(/\?edit=aadhaar&remove=1#personal$/);
    await expect(page.getByText('Remove your Aadhaar number from your profile?')).toBeVisible();
    await page.getByRole('button', { name: 'Remove Aadhaar number', exact: true }).click();
    await expect(page).toHaveURL(/\?saved=aadhaarRemoved#personal$/);
    await expect(page.getByRole('status')).toHaveText('Aadhaar number removed.');
    await expect(aadhaarRow).toContainText('Not given');
    await expect(page.getByRole('link', { name: `Remove ${LABEL}`, exact: true })).toHaveCount(0);
    expectNoSecret([await page.content()], 'HTML after the removal');
    expectNoSecret(await storageValues(page), 'storage');

    const bodies = await recorder.bodies();
    expect(bodies.length).toBeGreaterThan(0);
    expectNoSecret(bodies, 'answer body');
  });
  test('TC-R1-12-71 (no script) a Save before the script runs puts no Aadhaar number in the URL', async ({
    browser,
    world,
  }) => {
    await world.seedAccount(A1);
    const context = await browser.newContext({ baseURL: ORIGIN, javaScriptEnabled: false });
    try {
      const page = await context.newPage();
      await world.logIn(page, A1);
      await page.goto('/profile?edit=aadhaar');
      const form = page.getByRole('main').locator('form');
      await expect(form).toHaveAttribute('method', 'post');
      await page.getByLabel(LABEL, { exact: true }).fill(spaced(AA1));
      await Promise.all([
        page.waitForLoadState('load'),
        page.getByRole('button', { name: 'Save', exact: true }).click(),
      ]);
      await page.waitForLoadState('load');
      const url = decodeURIComponent(page.url()).replace(/\+/g, ' ');
      for (const secret of SECRETS) expect(url.includes(secret), url).toBe(false);
    } finally {
      await context.close();
    }
  });
});
