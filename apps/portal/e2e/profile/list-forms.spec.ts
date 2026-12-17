// The edit forms of the education list and of the languages (TC-R1-12-67: "Edit" opens the fields
// of the section; the browser check uses the rules of @prb/profile/rules).
import { recordAnswers, rowValue } from './page-helpers';
import { A2 } from './world';
import { expect, test } from './fixtures';

test.describe('the edit forms of the education and the languages', () => {
  test('TC-R1-12-67 (education) add, check, remove and save qualifications', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.goto('/profile');
    await page.getByRole('link', { name: 'Edit education', exact: true }).click();
    await expect(page).toHaveURL(/\?edit=education#education$/);

    const answers = recordAnswers(page);
    const add = page.getByRole('button', { name: 'Add a qualification' });
    await add.click();
    await add.click();
    const first = page.getByRole('group', { name: 'Qualification 1' });
    const second = page.getByRole('group', { name: 'Qualification 2' });
    await first.getByLabel('Level').selectOption({ label: 'Madhyamik' });
    await first.getByLabel('Board').fill('West Bengal Board of Secondary Education');
    await first.getByLabel('Year').fill('2016');
    await first.getByLabel('Roll number').fill('0412 1190 0087');
    await first.getByLabel('Percentage of marks').fill('60');
    await second.getByLabel('Level').selectOption({ label: 'Madhyamik' });
    await second.getByLabel('Year').fill('1900');
    await second.getByLabel('Percentage of marks').fill('61.5');
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const summary = page.getByRole('main').getByRole('alert');
    await expect(summary.getByRole('heading')).toHaveText('There are 3 problems');
    await expect(summary.getByRole('link')).toHaveText([
      'You gave this level already. Give each level once, except Other',
      'Enter the board',
      'Enter the year as 4 digits, from 1950 to this year',
    ]);
    await expect(second.getByLabel('Year')).toHaveAttribute('aria-invalid', 'true');
    expect(answers.filter((answer) => answer.method === 'PUT')).toEqual([]);

    await second.getByRole('button', { name: 'Remove Qualification 2' }).click();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Education saved.');
    await expect(rowValue(page, 'education', 'Madhyamik')).toContainText(
      'West Bengal Board of Secondary Education, 2016',
    );
    await expect(rowValue(page, 'education', 'Madhyamik')).toContainText('0412 1190 0087');
    expect(answers.filter((answer) => answer.method === 'PUT')).toEqual([
      { method: 'PUT', path: '/candidate/v1/profile/education', status: 200 },
    ]);
  });

  test('TC-R1-12-67 (education) Add and Remove clear the errors that show', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.goto('/profile?edit=education');

    const summary = page.getByRole('main').getByRole('alert');
    const invalid = page.locator('form [aria-invalid="true"]');
    const add = page.getByRole('button', { name: 'Add a qualification' });
    await add.click();
    await add.click();
    const first = page.getByRole('group', { name: 'Qualification 1' });
    const second = page.getByRole('group', { name: 'Qualification 2' });
    await first.getByLabel('Level').selectOption({ label: 'Madhyamik' });
    await first.getByLabel('Board').fill('West Bengal Board of Secondary Education');
    await first.getByLabel('Year').fill('2016');
    await first.getByLabel('Percentage of marks').fill('60');
    await second.getByLabel('Level').selectOption({ label: 'Madhyamik' });
    await second.getByLabel('Board').fill('West Bengal Board of Secondary Education');
    await second.getByLabel('Year').fill('2017');
    await second.getByLabel('Percentage of marks').fill('61.5');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    await save.click();
    await expect(summary.getByRole('link')).toHaveText([
      'You gave this level already. Give each level once, except Other',
    ]);
    await expect(second.getByLabel('Level')).toHaveAttribute('aria-invalid', 'true');

    // Add: the errors of the old rows go.
    await add.click();
    await expect(summary).toHaveCount(0);
    await expect(invalid).toHaveCount(0);

    // Remove: the errors go, and no error moves to another row.
    await save.click();
    await expect(summary.getByRole('heading')).toHaveText('There are 5 problems');
    await page
      .getByRole('group', { name: 'Qualification 1' })
      .getByRole('button', { name: 'Remove Qualification 1' })
      .click();
    await expect(summary).toHaveCount(0);
    await expect(invalid).toHaveCount(0);
  });

  test('TC-R1-12-67 (languages) 1 group for each language saves the choices', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.goto('/profile?edit=languages');
    await page
      .getByRole('group', { name: /^Bengali/ })
      .getByLabel('Read, write and speak')
      .check();
    await page
      .getByRole('group', { name: /^Nepali/ })
      .getByLabel('No')
      .check();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Language saved.');
    await expect(rowValue(page, 'languages', 'Bengali')).toHaveText('Read, write and speak');
    await expect(rowValue(page, 'languages', 'Nepali')).toHaveText('No');

    // The form shows the stored choices.
    await page.goto('/profile?edit=languages');
    await expect(page.getByRole('group', { name: /^Nepali/ }).getByLabel('No')).toBeChecked();
  });
});
