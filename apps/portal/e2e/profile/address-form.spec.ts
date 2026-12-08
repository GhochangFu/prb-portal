// The edit form of the address: the browser check and the server check (TC-R1-12-68), the 3
// dependent selects (TC-R1-12-69), and a stored HTML text that shows as text (TC-R1-12-75).
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { recordRequests } from './page-helpers';
import { A1, A2, ADDR1, ADDR2, PERS1 } from './world';
import { expect, test } from './fixtures';

const EN = JSON.parse(
  readFileSync(new URL('../../../../packages/ui/i18n/en.json', import.meta.url), 'utf8'),
) as Record<string, string>;
const LINE = 'House, street and locality';
const HTML_LINE = '<img src=x onerror="window.__x=1">';

// The error summary in the main area (the route announcer of Next.js also has role="alert").
function summary(page: Page): Locator {
  return page.getByRole('main').getByRole('alert');
}

// The error text that aria-describedby of the field names.
async function describedText(page: Page, field: Locator): Promise<Locator> {
  const ids = (await field.getAttribute('aria-describedby')) ?? '';
  expect(ids).not.toBe('');
  return page.locator(
    ids
      .split(' ')
      .map((id) => `[id="${id}"]`)
      .join(', '),
  );
}

test.describe('the edit form of the address', () => {
  test('TC-R1-12-68 the browser check runs at Save; the server check still runs', async ({
    page,
    world,
  }) => {
    const account = await world.seedAccount(A2);
    await world.logIn(page, A2);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    await page.goto('/profile');
    await page.getByRole('link', { name: 'Edit address', exact: true }).click();
    await expect(page).toHaveURL(/\?edit=address$/);

    // (a) No police station, and a PIN code of 5 digits.
    const requests = recordRequests(page);
    await page.getByLabel(LINE).fill(ADDR1.line);
    await page.getByLabel('District').selectOption({ label: 'Paschim Bardhaman' });
    await expect(page.getByLabel('Subdivision')).toBeEnabled();
    await page.getByLabel('Subdivision').selectOption({ label: 'Asansol Sadar' });
    await expect(page.getByLabel('Police station')).toBeEnabled();
    await page.getByLabel('Post office').fill(ADDR1.postOffice);
    await page.getByLabel('PIN code').fill('71330');
    await page.getByLabel('Nearest railway station').fill(ADDR1.railwayStation);
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const box = summary(page);
    await expect(box.getByRole('heading')).toHaveText('There are 2 problems');
    await expect(box.getByRole('link')).toHaveText([
      'Select your police station',
      'Enter the PIN code as 6 digits, like 713303',
    ]);
    await expect(box).toBeFocused();
    expect(requests.filter((request) => request.method === 'PUT')).toEqual([]);

    const fields: [link: string, field: Locator][] = [
      ['Select your police station', page.getByLabel('Police station')],
      ['Enter the PIN code as 6 digits, like 713303', page.getByLabel('PIN code')],
    ];
    for (const [text, field] of fields) {
      await box.getByRole('link', { name: text }).click();
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(await describedText(page, field)).toHaveText(text);
    }
    expect(requests.filter((request) => request.method === 'PUT')).toEqual([]);

    // (b) The 2 fields are correct; the body of the PUT gets a police station of another
    // subdivision.
    await page.getByLabel('Police station').selectOption({ label: 'Asansol (North)' });
    await page.getByLabel('PIN code').fill(ADDR1.pinCode);
    await page.route('**/candidate/v1/profile/address', async (route) => {
      const request = route.request();
      if (request.method() !== 'PUT') {
        await route.continue();
        return;
      }
      const body = request.postDataJSON() as { permanent: Record<string, string> };
      expect(body.permanent.subdivisionCode).toBe('TS11');
      body.permanent.policeStationCode = 'TP121';
      await route.continue({ postData: JSON.stringify(body) });
    });
    const before = await world.profileRow(account.id);
    const answer = page.waitForResponse(
      (res) =>
        res.url().endsWith('/candidate/v1/profile/address') && res.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await answer).status()).toBe(422);

    const title = EN['errsum.one'];
    expect(title).toBe('There is a problem');
    await expect(box.getByRole('heading')).toHaveText(title ?? '');
    await expect(box.getByRole('link')).toHaveText([
      'Select a police station of the chosen subdivision',
    ]);
    const station = page.getByLabel('Police station');
    await expect(station).toHaveAttribute('aria-invalid', 'true');
    await expect(await describedText(page, station)).toHaveText(
      'Select a police station of the chosen subdivision',
    );
    expect(await world.profileRow(account.id)).toEqual(before);
  });

  test('TC-R1-12-68 (empty selects) the summary links only the first empty select of each address', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    await page.goto('/profile?edit=address');

    // The permanent address has no district; the address for communication has a district and
    // no subdivision.
    const permanent = page.getByRole('group', { name: 'Permanent address' });
    await permanent.getByLabel(LINE).fill(ADDR1.line);
    await expect(permanent.getByLabel('District').locator('option')).toHaveCount(3);
    await permanent.getByLabel('Post office').fill(ADDR1.postOffice);
    await permanent.getByLabel('PIN code').fill(ADDR1.pinCode);
    await permanent.getByLabel('Nearest railway station').fill(ADDR1.railwayStation);
    await page.getByRole('radio', { name: 'No', exact: true }).check();
    const communication = page.getByRole('group', { name: 'Address for communication' });
    await communication.getByLabel(LINE).fill(ADDR2.line);
    await communication.getByLabel('District').selectOption({ label: 'Nadia' });
    await expect(communication.getByLabel('Subdivision')).toBeEnabled();
    await communication.getByLabel('Post office').fill(ADDR2.postOffice);
    await communication.getByLabel('PIN code').fill(ADDR2.pinCode);
    await communication.getByLabel('Nearest railway station').fill(ADDR2.railwayStation);
    const requests = recordRequests(page);
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const box = summary(page);
    await expect(box.getByRole('heading')).toHaveText('There are 2 problems');
    await expect(box.getByRole('link')).toHaveText([
      'Select your district',
      'Select your subdivision',
    ]);
    // Each link goes to a select that is enabled.
    const fields: [link: string, field: Locator][] = [
      ['Select your district', permanent.getByLabel('District')],
      ['Select your subdivision', communication.getByLabel('Subdivision')],
    ];
    for (const [text, field] of fields) {
      await expect(field).toBeEnabled();
      await box.getByRole('link', { name: text }).click();
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
    }
    for (const field of [
      permanent.getByLabel('Subdivision'),
      permanent.getByLabel('Police station'),
      communication.getByLabel('Police station'),
    ]) {
      await expect(field).toBeDisabled();
      await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    }
    expect(requests.filter((request) => request.method === 'PUT')).toEqual([]);
  });

  test('TC-R1-12-69 (load failure) a list that does not load shows a notice and its select stays disabled', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    const notice = page.getByRole('main').getByRole('alert');

    // (a) The list of the districts.
    await page.route('**/candidate/v1/masters/districts', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"internal"}' }),
    );
    await page.goto('/profile?edit=address');
    await expect(notice).toHaveText(EN['profile.mastersFailed'] ?? '');
    expect(EN['profile.mastersFailed']).toBe('We could not load the list. Reload the page.');
    await expect(page.getByLabel('District')).toBeDisabled();
    await expect(page.getByLabel('Subdivision')).toBeDisabled();
    await expect(page.getByLabel('Police station')).toBeDisabled();
    await page.unrouteAll();

    // (b) The list of the subdivisions of a district.
    await page.route('**/candidate/v1/masters/districts/*/subdivisions', (route) =>
      route.abort('failed'),
    );
    await page.goto('/profile?edit=address');
    await expect(notice).toHaveCount(0);
    await page.getByLabel('District').selectOption({ label: 'Paschim Bardhaman' });
    await expect(notice).toHaveText('We could not load the list. Reload the page.');
    await expect(page.getByLabel('District')).toBeEnabled();
    await expect(page.getByLabel('Subdivision')).toBeDisabled();
    await expect(page.getByLabel('Police station')).toBeDisabled();
  });

  test('TC-R1-12-69 the 3 selects depend on each other and work with the keyboard', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    await page.goto('/profile?edit=address');

    const district = page.getByLabel('District');
    const subdivision = page.getByLabel('Subdivision');
    const station = page.getByLabel('Police station');
    await expect(district.locator('option')).toHaveText([
      'Select district',
      'Nadia',
      'Paschim Bardhaman',
    ]);
    await expect(subdivision).toBeDisabled();
    await expect(station).toBeDisabled();

    // The keyboard only: the focus goes from the line to the district with Tab.
    await page.getByLabel(LINE).focus();
    await page.keyboard.press('Tab');
    await expect(district).toBeFocused();
    await page.keyboard.type('P');
    await expect(district).toHaveValue('TD1');
    await expect(subdivision).toBeEnabled();
    await expect(subdivision.locator('option')).toHaveText([
      'Select subdivision',
      'Asansol Sadar',
      'Durgapur',
    ]);
    await expect(station).toBeDisabled();

    await page.keyboard.press('Tab');
    await expect(subdivision).toBeFocused();
    await page.keyboard.type('A');
    await expect(subdivision).toHaveValue('TS11');
    await expect(station).toBeEnabled();
    await expect(station.locator('option')).toHaveText([
      'Select police station',
      'Asansol (North)',
      'Asansol (South)',
    ]);

    await page.keyboard.press('Tab');
    await expect(station).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(station).toHaveValue('TP111');

    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(district).toBeFocused();
    await page.keyboard.type('N');
    await expect(district).toHaveValue('TD2');
    await expect(subdivision).toHaveValue('');
    await expect(station).toHaveValue('');
    await expect(station).toBeDisabled();
    await expect(subdivision.locator('option')).toHaveText([
      'Select subdivision',
      'Krishnanagar Sadar',
    ]);
    await expect(page.locator('option', { hasText: 'Closed' })).toHaveCount(0);
  });

  test('TC-R1-12-75 a stored HTML text shows as text', async ({ page, world }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const api = world.api(page);
    expect((await api.put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    const address = {
      version: 1,
      permanent: { ...ADDR1, line: HTML_LINE },
      communicationSameAsPermanent: true,
      communication: null,
    };
    expect((await api.put('address', address)).status()).toBe(200);

    const dialogs: string[] = [];
    const console: string[] = [];
    page.on('dialog', (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    page.on('console', (message) => {
      console.push(message.text());
    });

    await page.goto('/profile');
    await expect(page.getByText(HTML_LINE)).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as { __x?: unknown }).__x)).toBeUndefined();

    await page.goto('/profile?edit=address');
    await expect(page.getByLabel(LINE)).toHaveValue(HTML_LINE);
    // The stored master codes are the selected values.
    await expect(page.getByLabel('District')).toHaveValue('TD1');
    await expect(page.getByLabel('Subdivision')).toHaveValue('TS11');
    await expect(page.getByLabel('Police station')).toHaveValue('TP111');
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as { __x?: unknown }).__x)).toBeUndefined();

    expect(dialogs).toEqual([]);
    expect(console.filter((text) => text.includes('Content Security Policy'))).toEqual([]);
  });
});
