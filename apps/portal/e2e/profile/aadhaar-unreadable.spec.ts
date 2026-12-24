// A stored Aadhaar number that does not decrypt (owner answer Q11 B): the read view shows a text
// and an action to enter the number again, in English and Bengali (TC-R1-12-81).
import { readFileSync } from 'node:fs';
import { axeViolations } from '../helpers';
import { recordBodies, rowValue } from './page-helpers';
import { A1, AA3, spaced } from './world';
import { expect, test } from './fixtures';

type Messages = Record<string, string>;

function messages(lang: 'en' | 'bn'): Messages {
  const file = new URL(`../../../../packages/ui/i18n/${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(file, 'utf8')) as Messages;
}

const EN = messages('en');
const BN = messages('bn');
const LABEL_EN = EN['profile.field.aadhaar'] ?? '';
const LABEL_BN = BN['profile.field.aadhaar'] ?? '';

// No text contains a secret.
function expectNoSecret(texts: readonly string[], secrets: readonly string[], where: string): void {
  for (const [index, text] of texts.entries()) {
    for (const secret of secrets) {
      expect(text.includes(secret), `${where} ${String(index)} contains a secret`).toBe(false);
    }
  }
}

test('TC-R1-12-81 the read view shows an unreadable Aadhaar number with an action', async ({
  page,
  world,
}) => {
  const account = await world.seedAccount(A1);
  await world.logIn(page, A1);
  await world.api(page).full();
  await world.badAadhaar(account.id, 'bit');
  const secrets = [AA3, spaced(AA3), '234123412346', ...(await world.secretTexts())];
  const recorder = recordBodies(page);
  const htmls: string[] = [];

  const unreadable = EN['profile.aadhaar.unreadable'] ?? '';
  const enterAgain = EN['profile.aadhaar.enterAgain'] ?? '';
  expect(unreadable).toBe('We cannot read your Aadhaar number. Enter it again.');
  expect(enterAgain).toBe('Enter it again');

  // (a) The read view, not an error page.
  await page.goto('/profile');
  await expect(page.getByRole('heading', { level: 1, name: 'Your profile' })).toBeVisible();
  const row = rowValue(page, 'personal', LABEL_EN);
  await expect(row).toContainText(unreadable);
  // The link has the hidden field name, as the links Change and Remove.
  const link = row.getByRole('link', { name: `${enterAgain} ${LABEL_EN}`, exact: true });
  await expect(link).toHaveText(`${enterAgain} ${LABEL_EN}`);
  expect(await link.getAttribute('href')).toMatch(/\?edit=aadhaar#personal$/);
  await expect(row).not.toContainText('XXXX XXXX');
  await expect(row).not.toContainText('Not given');
  await expect(row.getByRole('link', { name: `Change ${LABEL_EN}`, exact: true })).toHaveCount(0);
  await expect(row.getByRole('link', { name: `Remove ${LABEL_EN}`, exact: true })).toHaveAttribute(
    'href',
    '?edit=aadhaar&remove=1#personal',
  );
  await expect(rowValue(page, 'personal', "Father's name")).toHaveText('SUBRATA MONDAL');
  await expect(rowValue(page, 'address', 'Permanent address')).toContainText('West Bengal');
  await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('5 of 5 sections complete');
  expect(await axeViolations(page)).toEqual([]);
  htmls.push(await page.content());

  // (b) Enter the number again.
  await link.click();
  await expect(page).toHaveURL(/\?edit=aadhaar#personal$/);
  await page.getByLabel(LABEL_EN, { exact: true }).fill(spaced(AA3));
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(EN['profile.saved.aadhaar'] ?? '');
  await expect(rowValue(page, 'personal', LABEL_EN)).toContainText('XXXX XXXX 2341');
  htmls.push(await page.content());

  // (c) The new bytes do not decrypt; the Bengali page.
  await world.badAadhaar(account.id, 'bit');
  secrets.push(...(await world.secretTexts()));
  await page.goto('/bn/profile');
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  const bnRow = rowValue(page, 'personal', LABEL_BN);
  await expect(bnRow).toContainText(BN['profile.aadhaar.unreadable'] ?? '');
  await expect(
    bnRow.getByRole('link', {
      name: `${BN['profile.aadhaar.enterAgain'] ?? ''} ${LABEL_BN}`,
      exact: true,
    }),
  ).toBeVisible();
  await expect(bnRow).not.toContainText('XXXX XXXX');
  const bnNotGiven = BN['profile.notGiven'] ?? '';
  expect(bnNotGiven).not.toBe('');
  await expect(bnRow).not.toContainText(bnNotGiven);
  const bnChange = BN['review.change'] ?? '';
  expect(bnChange).not.toBe('');
  await expect(bnRow.getByRole('link', { name: bnChange })).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  htmls.push(await page.content());

  // (d) Remove the unreadable number.
  await page.goto('/profile');
  await rowValue(page, 'personal', LABEL_EN)
    .getByRole('link', { name: `Remove ${LABEL_EN}`, exact: true })
    .click();
  await expect(page).toHaveURL(/\?edit=aadhaar&remove=1#personal$/);
  await page.getByRole('button', { name: 'Remove Aadhaar number', exact: true }).click();
  await expect(page).toHaveURL(/\?saved=aadhaarRemoved#personal$/);
  await expect(rowValue(page, 'personal', LABEL_EN)).toContainText('Not given');
  htmls.push(await page.content());

  // (e) No secret in an answer body or in the HTML.
  const bodies = await recorder.bodies();
  expect(bodies.length).toBeGreaterThan(0);
  expectNoSecret(bodies, secrets, 'answer body');
  expectNoSecret(htmls, secrets, 'HTML');
});
