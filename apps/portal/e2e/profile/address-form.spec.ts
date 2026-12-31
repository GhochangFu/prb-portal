// The edit form of the address: the browser check and the server check (TC-R1-12-68), the state
// and the 2 fields that depend on it (TC-R1-12-69), and a stored HTML text that shows as text
// (TC-R1-12-75).
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { WEST_BENGAL_STATE_CODE } from '@prb/profile/rules';
import { recordRequests } from './page-helpers';
import { A1, A2, ADDR1, ADDR2, ADDR3, PERS1, addressBody } from './world';
import { expect, test } from './fixtures';

const EN = JSON.parse(
  readFileSync(new URL('../../../../packages/ui/i18n/en.json', import.meta.url), 'utf8'),
) as Record<string, string>;
const LINE = 'House, street and locality';
const CONFIRM = 'Confirm state of permanent residence';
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
      // R1-157: the box also names the rules above it.
      .filter((id) => !id.endsWith('-rules'))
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
    await expect(page).toHaveURL(/\?edit=address#address$/);

    // (a) West Bengal, no police station, and a PIN code of 5 digits.
    const requests = recordRequests(page);
    await page.getByLabel(/^State/).selectOption({ label: 'West Bengal' });
    await page.getByLabel(CONFIRM).selectOption({ label: 'West Bengal' });
    await expect(page.getByLabel('District')).toBeEnabled();
    await page.getByLabel(LINE).fill(ADDR1.line);
    await page.getByLabel('District').selectOption({ label: 'Paschim Bardhaman' });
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
    // district (the district stays TD1).
    await page.getByLabel('Police station').selectOption({ label: 'Asansol (North)' });
    await page.getByLabel('PIN code').fill(ADDR1.pinCode);
    await page.route('**/candidate/v1/profile/address', async (route) => {
      const request = route.request();
      if (request.method() !== 'PUT') {
        await route.continue();
        return;
      }
      const body = request.postDataJSON() as { permanent: Record<string, unknown> };
      expect(body.permanent).toEqual(ADDR1);
      body.permanent.policeStationCode = 'TP211';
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
    const mismatch = EN['profile.error.policeStationCode.master_mismatch'] ?? '';
    expect(mismatch).toBe('Select a police station of the chosen district');
    await expect(box.getByRole('link')).toHaveText([mismatch]);
    const station = page.getByLabel('Police station');
    await expect(station).toHaveAttribute('aria-invalid', 'true');
    await expect(await describedText(page, station)).toHaveText(mismatch);
    expect(await world.profileRow(account.id)).toEqual(before);
  });

  test('TC-R1-12-68 (empty selects) the summary links only the selects that are enabled', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    await page.goto('/profile?edit=address');

    // The permanent address is in West Bengal and has no district; the address for
    // communication has no state.
    const permanent = page.getByRole('group', { name: 'Permanent address' });
    await permanent.getByLabel(LINE).fill(ADDR1.line);
    await permanent.getByLabel(/^State/).selectOption({ label: 'West Bengal' });
    await permanent.getByLabel(CONFIRM).selectOption({ label: 'West Bengal' });
    await expect(permanent.getByLabel('District').locator('option')).toHaveCount(3);
    await permanent.getByLabel('Post office').fill(ADDR1.postOffice);
    await permanent.getByLabel('PIN code').fill(ADDR1.pinCode);
    await permanent.getByLabel('Nearest railway station').fill(ADDR1.railwayStation);
    await page.getByRole('radio', { name: 'No', exact: true }).check();
    const communication = page.getByRole('group', { name: 'Address for communication' });
    await communication.getByLabel(LINE).fill(ADDR2.line);
    await expect(communication.getByLabel(/^State/).locator('option')).toHaveCount(4);
    await communication.getByLabel('Post office').fill(ADDR2.postOffice);
    await communication.getByLabel('PIN code').fill(ADDR2.pinCode);
    await communication.getByLabel('Nearest railway station').fill(ADDR2.railwayStation);
    const requests = recordRequests(page);
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const box = summary(page);
    await expect(box.getByRole('heading')).toHaveText('There are 2 problems');
    await expect(box.getByRole('link')).toHaveText(['Select your district', 'Select your state']);
    // Each link goes to a select that is enabled.
    const fields: [link: string, field: Locator][] = [
      ['Select your district', permanent.getByLabel('District')],
      ['Select your state', communication.getByLabel(/^State/)],
    ];
    for (const [text, field] of fields) {
      await expect(field).toBeEnabled();
      await box.getByRole('link', { name: text }).click();
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
    }
    for (const field of [
      permanent.getByLabel('Police station'),
      communication.getByLabel('District'),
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
    const failed = EN['profile.mastersFailed'] ?? '';
    expect(failed).toBe('We could not load the list. Reload the page.');

    // (a) The list of the states.
    await page.route('**/candidate/v1/masters/states', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"internal"}' }),
    );
    await page.goto('/profile?edit=address');
    await expect(notice).toHaveText(failed);
    await expect(page.getByLabel(/^State/)).toBeDisabled();
    await expect(page.getByLabel('District')).toBeDisabled();
    await expect(page.getByLabel('Police station')).toBeDisabled();
    await page.unrouteAll();

    // (b) The list of the districts.
    await page.route('**/candidate/v1/masters/districts', (route) => route.abort('failed'));
    await page.goto('/profile?edit=address');
    await expect(notice).toHaveCount(0);
    await page.getByLabel(/^State/).selectOption({ label: 'West Bengal' });
    await expect(notice).toHaveText(failed);
    await expect(page.getByLabel(/^State/)).toBeEnabled();
    await expect(page.getByLabel('District')).toBeDisabled();
    await expect(page.getByLabel('Police station')).toBeDisabled();
    await page.unrouteAll();

    // (c) The list of the police stations of a district.
    await page.route('**/candidate/v1/masters/districts/*/police-stations', (route) =>
      route.abort('failed'),
    );
    await page.goto('/profile?edit=address');
    await expect(notice).toHaveCount(0);
    await page.getByLabel(/^State/).selectOption({ label: 'West Bengal' });
    await page.getByLabel('District').selectOption({ label: 'Paschim Bardhaman' });
    await expect(notice).toHaveText(failed);
    await expect(page.getByLabel('District')).toBeEnabled();
    await expect(page.getByLabel('Police station')).toBeDisabled();
  });

  test('TC-R1-12-69 (loading) the state select is disabled while its list loads', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);

    // The answer of the list of the states waits until the test releases it.
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = false;
    await page.route('**/candidate/v1/masters/states', async (route) => {
      asked = true;
      await held;
      await route.continue();
    });
    await page.goto('/profile?edit=address');
    await expect.poll(() => asked).toBe(true);
    const state = page.getByLabel(/^State/);
    await expect(state).toBeDisabled();
    await expect(page.getByLabel('District')).toBeDisabled();
    await expect(page.getByLabel('Police station')).toBeDisabled();

    release();
    await expect(state).toBeEnabled();
    await expect(state.locator('option')).toHaveCount(4);
  });

  test('TC-R1-12-69 the state, the district and the police station depend on each other', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    expect((await world.api(page).put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    await page.goto('/profile?edit=address');

    const group = page.getByRole('group', { name: 'Permanent address' });
    const state = group.getByLabel(/^State/);
    const district = group.getByLabel('District');
    const station = group.getByLabel('Police station');
    await expect(state.locator('option')).toHaveText([
      'Select state',
      'Assam',
      'Delhi',
      'West Bengal',
    ]);
    // No state: the 2 lower selects are disabled and have only their empty option.
    await expect(district).toBeDisabled();
    await expect(station).toBeDisabled();
    await expect(district.locator('option')).toHaveText(['Select district']);
    await expect(station.locator('option')).toHaveText(['Select police station']);

    // The keyboard only: the focus goes from the line to the state with Tab.
    await group.getByLabel(LINE).focus();
    await page.keyboard.press('Tab');
    await expect(state).toBeFocused();
    await page.keyboard.type('W');
    await expect(state).toHaveValue(WEST_BENGAL_STATE_CODE);
    await expect(district).toBeEnabled();
    await expect(district.locator('option')).toHaveText([
      'Select district',
      'Nadia',
      'Paschim Bardhaman',
    ]);
    await expect(station).toBeDisabled();

    // The state confirmation (R1-61) is directly after the state in the tab order.
    await page.keyboard.press('Tab');
    await expect(group.getByLabel(CONFIRM)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(district).toBeFocused();
    await page.keyboard.type('P');
    await expect(district).toHaveValue('TD1');
    await expect(station).toBeEnabled();
    await expect(station.locator('option')).toHaveText([
      'Select police station',
      'Asansol (North)',
      'Asansol (South)',
      'Durgapur',
    ]);

    await page.keyboard.press('Tab');
    await expect(station).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(station).toHaveValue('TP111');

    await page.keyboard.press('Shift+Tab');
    await expect(district).toBeFocused();
    await page.keyboard.type('N');
    await expect(district).toHaveValue('TD2');
    await expect(station).toHaveValue('');
    await expect(station.locator('option')).toHaveText(['Select police station', 'Kotwali']);
    await expect(page.locator('option', { hasText: 'Closed' })).toHaveCount(0);
    await expect(page.locator('option', { hasText: 'Hidden' })).toHaveCount(0);
    await expect(page.locator('option', { hasText: 'Lakshadweep' })).toHaveCount(0);
    await expect(page.getByLabel('Subdivision')).toHaveCount(0);
    await expect(page.getByLabel('Commissionerate')).toHaveCount(0);

    // Another state: 2 empty text fields, and no select for them.
    await page.keyboard.press('Shift+Tab');
    await expect(group.getByLabel(CONFIRM)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(state).toBeFocused();
    await page.keyboard.type('A');
    await expect(state).toHaveValue('IN-AS');
    for (const field of [district, station]) {
      await expect(field).toHaveJSProperty('tagName', 'INPUT');
      await expect(field).toHaveAttribute('type', 'text');
      await expect(field).toHaveValue('');
    }
    await expect(group.locator('select')).toHaveCount(2);
  });

  test('TC-R1-12-69 (stored, another state) the form shows the stored names of the state', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    const api = world.api(page);
    expect((await api.put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    const address = { version: 1, ...addressBody(ADDR3) };
    expect((await api.put('address', address)).status()).toBe(200);

    await page.goto('/profile?edit=address');
    const group = page.getByRole('group', { name: 'Permanent address' });
    const district = group.getByLabel('District');
    const station = group.getByLabel('Police station');
    // R1-93 (owner answer Q7 b): the saved state is locked, a read-only value with no select.
    await expect(group.getByRole('group', { name: 'State', exact: true })).toContainText('Assam');
    await expect(group.getByRole('combobox', { name: /^State/ })).toHaveCount(0);
    await expect(group.getByLabel(LINE)).toHaveValue(ADDR3.line);
    for (const [field, name] of [
      [district, ADDR3.districtName],
      [station, ADDR3.policeStationName],
    ] as const) {
      await expect(field).toHaveJSProperty('tagName', 'INPUT');
      await expect(field).toHaveValue(name);
    }
  });

  test('TC-R1-12-75 a stored HTML text shows as text', async ({ page, world }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    const api = world.api(page);
    expect((await api.put('personal', { version: 0, ...PERS1 })).status()).toBe(200);
    const address = { version: 1, ...addressBody({ ...ADDR1, line: HTML_LINE }) };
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
    await expect(
      page
        .getByRole('group', { name: 'Permanent address' })
        .getByRole('group', { name: 'State', exact: true }),
    ).toContainText('West Bengal');
    await expect(page.getByLabel('District')).toHaveValue('TD1');
    await expect(page.getByLabel('Police station')).toHaveValue('TP111');
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await page.evaluate(() => (window as { __x?: unknown }).__x)).toBeUndefined();

    expect(dialogs).toEqual([]);
    expect(console.filter((text) => text.includes('Content Security Policy'))).toEqual([]);
  });
});
