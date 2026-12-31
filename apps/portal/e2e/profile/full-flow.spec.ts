// The full flow (TC-R1-12-76): a new account from the registration API fills the whole profile
// through the screens only, with the real clock.
import type { Locator, Page } from '@playwright/test';
import { testPassword } from '@prb/testing';
import { chooseResidenceState, rowValue } from './page-helpers';
import { registerAccount } from './registration';
import { ADDR1, ADDR3, AA1, EDU1, PERS1, spaced, type AccountInput } from './world';
import { firstNumberToday } from '../account/support';
import { expect, test } from './fixtures';

// The account A3 of TC-R1-12-76.
const A3: AccountInput = {
  name: 'অনন্যা মণ্ডল'.normalize('NFC'),
  dateOfBirth: '2003-08-14',
  mobile: '9876500003',
  email: 'm9876500003@example.test',
  password: testPassword('candidate'),
};

const PROFILE_ACTIONS = [
  'profile.personal_update',
  'profile.aadhaar_set',
  'profile.address_update',
  'profile.education_update',
  'profile.languages_update',
];

async function save(page: Page, status: string): Promise<void> {
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(status);
}

// The fields of 1 address in the group (fieldset) of the legend. West Bengal: the 2 selects.
// Another state: the 2 text fields.
async function fillAddress(
  group: Locator,
  address: typeof ADDR1 | typeof ADDR3,
  stateName: string,
): Promise<void> {
  await group.getByLabel('House, street and locality').fill(address.line);
  const state = group.getByRole('combobox', { name: /^State/ });
  if ((await state.count()) > 0) {
    await state.selectOption({ label: stateName });
    await expect(state).toHaveValue(address.stateCode);
  } else {
    // R1-93 (owner answer Q7 b): the locked state of the permanent address is read-only.
    await expect(group.getByRole('group', { name: 'State', exact: true })).toContainText(stateName);
  }
  // The state confirmation of the permanent address (R1-61): the communication address has none.
  const confirm = group.getByLabel('Confirm state of permanent residence');
  if ((await confirm.count()) > 0) await confirm.selectOption({ label: stateName });
  const district = group.getByLabel('District');
  const station = group.getByLabel('Police station');
  if (address.districtCode === null) {
    await district.fill(address.districtName);
    await station.fill(address.policeStationName);
  } else {
    await expect(district).toBeEnabled();
    await expect(district.locator(`option[value="${address.districtCode}"]`)).toHaveCount(1);
    await district.selectOption(address.districtCode);
    await expect(station).toBeEnabled();
    await expect(station.locator(`option[value="${address.policeStationCode}"]`)).toHaveCount(1);
    await station.selectOption(address.policeStationCode);
  }
  await group.getByLabel('Post office').fill(address.postOffice);
  await group.getByLabel('PIN code').fill(address.pinCode);
  await group.getByLabel('Nearest railway station').fill(address.railwayStation);
}

test.describe('the full flow of the profile', () => {
  test('TC-R1-12-76 a new account fills the whole profile through the screens', async ({
    page,
    request,
    world,
  }) => {
    test.setTimeout(120_000);
    const registrationNumber = await registerAccount(request, world, A3);
    expect(registrationNumber).toBe(firstNumberToday());
    await world.logIn(page, A3);
    await page.goto('/profile');
    await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('1 of 5 sections complete');

    // The personal details.
    await page.getByRole('link', { name: 'Edit personal details', exact: true }).click();
    // R1-93 (owner answer Q7 b): the state of permanent residence comes first.
    await chooseResidenceState(page, ADDR1.stateCode);
    await page.getByLabel("Father's name").fill(PERS1.fatherName);
    await page.getByLabel("Mother's name").fill(PERS1.motherName);
    await page.getByLabel('Gender').selectOption(PERS1.gender);
    await page.getByLabel('Category').selectOption(PERS1.category);
    // R1-142: the category OBC opens the list of the OBC communities.
    await page.getByLabel('OBC community').selectOption({ label: 'Kurmi' });
    await page.getByLabel('Marital status').selectOption({ label: 'Unmarried' });
    await save(page, 'Personal details saved.');

    // The Aadhaar number.
    await page.getByRole('link', { name: 'Change Aadhaar number (optional)', exact: true }).click();
    await page.getByLabel('Aadhaar number (optional)', { exact: true }).fill(spaced(AA1));
    await save(page, 'Aadhaar number saved.');

    // The address: the permanent address, No, the address for communication.
    await page.getByRole('link', { name: 'Edit address', exact: true }).click();
    await fillAddress(page.getByRole('group', { name: 'Permanent address' }), ADDR1, 'West Bengal');
    await page
      .getByRole('group', {
        name: 'Is your address for communication the same as your permanent address?',
      })
      .getByLabel('No', { exact: true })
      .check();
    await fillAddress(
      page.getByRole('group', { name: 'Address for communication' }),
      ADDR3,
      'Assam',
    );
    await save(page, 'Address saved.');

    // The education.
    await page.getByRole('link', { name: 'Edit education', exact: true }).click();
    const add = page.getByRole('button', { name: 'Add a qualification' });
    for (const [index, item] of EDU1.entries()) {
      await add.click();
      const group = page.getByRole('group', { name: `Qualification ${String(index + 1)}` });
      await group.getByLabel('Level').selectOption(item.level);
      await group.getByLabel('Board').fill(item.board);
      await group.getByLabel('Year').fill(String(item.year));
      await group.getByLabel('Roll number').fill(item.rollNumber ?? '');
      await group.getByLabel('Percentage of marks').fill(String(item.marks));
    }
    await save(page, 'Education saved.');

    // The languages.
    await page.getByRole('link', { name: 'Edit language', exact: true }).click();
    await page
      .getByRole('group', { name: /^Bengali/ })
      .getByLabel('Read, write and speak')
      .check();
    await page
      .getByRole('group', { name: /^Nepali/ })
      .getByLabel('No')
      .check();
    await save(page, 'Language saved.');
    // R1-152: the last section completes the profile, so the preview opens.
    await expect(page).toHaveURL(/\/profile\/preview\?saved=languages$/);

    // Reload the profile.
    await page.goto('/profile');
    await page.reload();
    await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('5 of 5 sections complete');
    const rows: [section: string, label: string, value: string][] = [
      ['personal', 'Date of birth', '14 August 2003'],
      ['personal', "Father's name", PERS1.fatherName],
      ['personal', "Mother's name", PERS1.motherName],
      ['personal', 'Gender', 'Female'],
      ['personal', 'Category', 'Other Backward Classes (OBC)'],
      ['personal', 'OBC community', 'Kurmi'],
      ['personal', 'Marital status', 'Unmarried'],
      [
        'address',
        'Permanent address',
        '12/3 Station Road, Ushagram, Asansol (North), Paschim Bardhaman, West Bengal 713303',
      ],
      [
        'address',
        'Address for communication',
        '45 Lake View Road, Sample Town, Sample District, Assam 560001',
      ],
      ['languages', 'Bengali', 'Read, write and speak'],
      ['languages', 'Nepali', 'No'],
    ];
    for (const [section, label, value] of rows) {
      await expect(rowValue(page, section, label), label).toHaveText(value);
    }
    await expect(rowValue(page, 'personal', "Candidate's name")).toContainText(A3.name);
    const communication = rowValue(page, 'address', 'Address for communication');
    for (const part of ['Sample District', 'Sample Town', 'Assam']) {
      await expect(communication).toContainText(part);
    }
    await expect(rowValue(page, 'personal', 'Aadhaar number (optional)')).toContainText(
      'XXXX XXXX 2346',
    );
    const madhyamik = rowValue(page, 'education', 'Madhyamik');
    await expect(madhyamik).toContainText('West Bengal Board of Secondary Education, 2019');
    await expect(madhyamik).toContainText('Roll number 0412 1190 0087');
    await expect(madhyamik).toContainText('Percentage of marks 60%');
    const higher = rowValue(page, 'education', 'Higher Secondary');
    await expect(higher).toContainText('West Bengal Council of Higher Secondary Education, 2021');
    await expect(higher).toContainText('Percentage of marks 60%');

    // The audit events of A3 after the registration.
    const accountId = await world.accountIdOf(registrationNumber);
    const actions = (await world.accountEvents(accountId)).map((event) => String(event.action));
    const registered = actions.indexOf('account.register');
    expect(registered).toBeGreaterThanOrEqual(0);
    expect(actions.slice(registered + 1)).toEqual(PROFILE_ACTIONS);
    const chain = await world.checkChain();
    expect(chain).toHaveLength(2);
    for (const result of chain) expect(result).toMatchObject({ status: 'ok', reason: null });
  });
});
