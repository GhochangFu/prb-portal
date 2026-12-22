// The show-password button and the field icons of the log-in page (R1-96, owner decision 7 of
// 2026-12-22). Signed out; no services: the call of the log-in form gets a synthetic answer.
import { expect, test } from '@playwright/test';
import { axeViolations, BASE_URL, collectCspMessages, V375 } from './helpers';

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

for (const viewport of [{ width: 1366, height: 768 }, V375])
  test(`TC-R1-96-49 TC-R1-96-50 show password on the log-in page at ${String(viewport.width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const csp = collectCspMessages(page);
    await page.route('**/candidate/v1/**', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"error":"unauthorized"}',
      }),
    );
    await page.goto(`${BASE_URL}/log-in`);
    const main = page.locator('main');
    const password = page.getByLabel('Password');
    const show = main.getByRole('button', { name: 'Show password', exact: true });
    const hide = main.getByRole('button', { name: 'Hide password', exact: true });
    await expect(show).toBeVisible();
    await expect(main.locator('.rb-ctl-icon svg')).toHaveCount(2);
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(await axeViolations(page)).toEqual([]);

    // Paste works in the hidden box and in the shown box.
    await page.evaluate(() => navigator.clipboard.writeText('TEST-one'));
    await password.focus();
    await page.keyboard.press('ControlOrMeta+V');
    await expect(password).toHaveValue('TEST-one');
    await show.click();
    await expect(password).toHaveAttribute('type', 'text');
    await expect(password).toHaveAttribute('autocomplete', 'current-password');
    await password.focus();
    await page.keyboard.press('End');
    await page.keyboard.press('ControlOrMeta+V');
    await expect(password).toHaveValue('TEST-oneTEST-one');
    expect(await axeViolations(page)).toEqual([]);
    await hide.click();
    await expect(password).toHaveAttribute('type', 'password');
    await expect(password).toHaveValue('TEST-oneTEST-one');

    // The keyboard: the button is directly after its box; the submit hides the password.
    await password.focus();
    await page.keyboard.press('Tab');
    await expect(show).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(password).toHaveAttribute('type', 'text');
    await main.getByLabel('Mobile number or registration number').fill('9876500001');
    await main.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(password).toHaveAttribute('type', 'password');
    await expect(show).toBeVisible();
    expect(csp).toEqual([]);
  });
