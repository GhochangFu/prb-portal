// The Bengali profile (TC-R1-12-70): the texts of bn.json, Bengali text as typed (NFC), Bengali
// digits in the date, and Latin digits in the identifiers.
import { readFileSync } from 'node:fs';
import { formatDate } from '@prb/ui';
import type { Locator } from '@playwright/test';
import { rowValue } from './page-helpers';
import { A1 } from './world';
import { expect, test } from './fixtures';

const BN = JSON.parse(
  readFileSync(new URL('../../../../packages/ui/i18n/bn.json', import.meta.url), 'utf8'),
) as Record<string, string>;

function bn(key: string): string {
  const value = BN[key];
  if (value === undefined) throw new Error(`bn.json has no key ${key}`);
  return value;
}

// The labels of the read view (the keys profile.field.* of the rows).
const READ_LABELS = [
  'profile.field.name',
  'profile.field.dateOfBirth',
  'profile.field.fatherName',
  'profile.field.motherName',
  'profile.field.gender',
  'profile.field.aadhaar',
  'profile.field.mobile',
  'profile.field.email',
  'profile.field.permanentAddress',
  'profile.field.communicationAddress',
];
const SECTION_KEYS = Object.keys(BN).filter((key) => key.startsWith('profile.section.'));
const FATHER = 'সুব্রত মণ্ডল';

function codePoints(text: string): number[] {
  const points: number[] = [];
  for (const char of text) points.push(char.codePointAt(0) ?? 0);
  return points;
}

async function optionTexts(select: Locator): Promise<string[]> {
  return (await select.locator('option').allTextContents()).map((text) => text.normalize('NFC'));
}

test.describe('the Bengali profile', () => {
  test('TC-R1-12-70 the Bengali profile shows Bengali text and keeps identifiers in Latin digits', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await world.api(page).full();
    await page.goto('/bn/profile');

    await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
    await expect(page.locator('h1')).toHaveText(bn('profile.title'));
    expect(SECTION_KEYS.length).toBeGreaterThan(0);
    for (const key of SECTION_KEYS) {
      await expect(page.getByRole('heading', { name: bn(key), exact: true }), key).toBeVisible();
    }
    const labels = await page.locator('dt').allTextContents();
    for (const key of READ_LABELS) expect(labels, key).toContain(bn(key));

    const dateOfBirth = formatDate(A1.dateOfBirth, 'bn');
    expect(dateOfBirth).not.toMatch(/[0-9]/);
    await expect(rowValue(page, 'personal', bn('profile.field.dateOfBirth'))).toHaveText(
      dateOfBirth,
    );
    await expect(page.locator('main').getByText('WBPRB26R0000001', { exact: true })).toBeVisible();
    await expect(rowValue(page, 'personal', bn('profile.field.aadhaar'))).toContainText(
      'XXXX XXXX 2346',
    );

    // The Bengali edit link of the personal details; a Bengali father's name.
    await page.getByRole('link', { name: bn('profile.edit.personal'), exact: true }).click();
    await expect(page).toHaveURL(/\/bn\/profile\?edit=personal#personal$/);
    await page.getByLabel(bn('profile.field.fatherName')).fill(FATHER);
    await page.getByRole('button', { name: bn('profile.save'), exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(bn('profile.saved.personal'));
    const father = rowValue(page, 'personal', bn('profile.field.fatherName'));
    await expect(father).toHaveText(FATHER.normalize('NFC'));
    expect(codePoints((await father.textContent()) ?? '')).toEqual(
      codePoints(FATHER.normalize('NFC')),
    );

    // The category: the Bengali text of OBC.
    await expect(rowValue(page, 'personal', bn('frame.category'))).toHaveText(
      bn('profile.category.OBC'),
    );

    // The address form: the Bengali names of the masters.
    await page.getByRole('link', { name: bn('profile.edit.address'), exact: true }).click();
    await expect(page).toHaveURL(/\/bn\/profile\?edit=address#address$/);
    // R1-93 (owner answer Q7 b): the saved state is locked, a read-only value with its Bengali name.
    const state = page
      .getByRole('group', { name: bn('profile.field.permanentAddress') })
      .getByRole('group', { name: bn('profile.field.state'), exact: true });
    await expect(state).toContainText('পশ্চিমবঙ্গ'.normalize('NFC'));
    const district = page.getByLabel(bn('profile.field.district'));
    await expect
      .poll(() => optionTexts(district))
      .toEqual(expect.arrayContaining(['নদিয়া'.normalize('NFC'), 'পশ্চিম বর্ধমান'.normalize('NFC')]));
    const station = page.getByLabel(bn('profile.field.policeStation'));
    await expect
      .poll(() => optionTexts(station))
      .toEqual(expect.arrayContaining(['আসানসোল (উত্তর)'.normalize('NFC')]));
    await expect
      .poll(async () =>
        ((await station.locator('option:checked').textContent()) ?? '').normalize('NFC'),
      )
      .toBe('আসানসোল (উত্তর)'.normalize('NFC'));
    // No field of the subdivision (the texts that bn.json had for it).
    for (const removed of ['মহকুমা', 'মহকুমা বেছে নিন']) {
      await expect(page.getByLabel(removed, { exact: true })).toHaveCount(0);
      await expect(page.locator('label', { hasText: removed })).toHaveCount(0);
      await expect(page.locator('option', { hasText: removed })).toHaveCount(0);
    }
    // The district and the police station (R1-93: the locked state has no select and no
    // confirmation select).
    await expect(page.locator('main select')).toHaveCount(2);
  });
});
