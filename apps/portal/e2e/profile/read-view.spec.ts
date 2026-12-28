// The read view p08 of the profile (TC-R1-12-65, TC-R1-12-66).
import type { Locator, Page } from '@playwright/test';
import { V1280, V390 } from '../helpers';
import { A1, A2 } from './world';
import { expect, test } from './fixtures';

const SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'] as const;
const LINK_NAMES = ['Personal details', 'Contact details', 'Address', 'Education', 'Language'];
const INTRO =
  'Each new application copies these details. A change here does not change an application that you submitted.';

function section(page: Page, id: (typeof SECTIONS)[number]): Locator {
  return page.locator(`#${id}`);
}

// The dd of the row of the section with the label (the dt) exactly.
function rowValue(area: Locator, label: string): Locator {
  return area
    .locator('.rb-review-row')
    .filter({ has: area.page().locator('dt').getByText(label, { exact: true }) })
    .locator('dd');
}

function sectionLinks(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Profile sections' }).getByRole('link');
}

test.describe('the profile read view', () => {
  test('TC-R1-12-65 the read view shows the full profile and no full Aadhaar number', async ({
    page,
    world,
  }) => {
    await world.seedAccount(A1);
    await world.logIn(page, A1);
    await world.api(page).full();
    await page.setViewportSize(V1280);
    await page.goto('/profile');

    await expect(page.getByRole('heading', { level: 1, name: 'Your profile' })).toBeVisible();
    await expect(page.getByText(INTRO)).toBeVisible();
    const card = page.locator('.rb-profile-card');
    await expect(card.getByText('AM', { exact: true })).toBeVisible();
    await expect(card.locator('.rb-profile-name')).toHaveText('ANANYA MONDAL');
    await expect(card.locator('.rb-profile-id')).toContainText('Registration no. WBPRB26R0000001');
    await expect(card.locator('.rb-verified')).toContainText('Mobile number verified');
    await expect(card.locator('.rb-verified')).toContainText('Email ID verified');
    await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('5 of 5 sections complete');
    await expect(card.getByText('You can apply to open advertisements.')).toBeVisible();
    const progress = card.locator('progress');
    await expect(progress).toHaveAttribute('max', '5');
    await expect(progress).toHaveAttribute('value', '5');

    const links = sectionLinks(page);
    await expect(links).toHaveCount(5);
    for (const [index, name] of LINK_NAMES.entries()) {
      const link = links.nth(index);
      await expect(link).toHaveAccessibleName(`${name} (Complete)`);
      await expect(link.locator('svg')).toHaveCount(1);
    }

    const personal = section(page, 'personal');
    const rows: [string, string][] = [
      ['Date of birth', '14 August 2003'],
      ["Father's name", 'SUBRATA MONDAL'],
      ["Mother's name", 'MITA MONDAL'],
      ['Gender', 'Female'],
      // R1-93: the locked state of permanent residence (the state of the address).
      ['State of permanent residence', 'West Bengal'],
      ['Category', 'Other Backward Classes (OBC)'],
      // R1-142: only for the category OBC.
      ['OBC community', 'Kurmi'],
      ['Marital status', 'Unmarried'],
      ['Religion', 'Not given'],
    ];
    for (const [label, value] of rows) {
      await expect(rowValue(personal, label), label).toHaveText(value);
    }
    // The name has the hint under it (R1-61).
    await expect(rowValue(personal, "Candidate's name")).toContainText('ANANYA MONDAL');
    await expect(rowValue(personal, 'Aadhaar number (optional)')).toContainText('XXXX XXXX 2346');
    // The 6 rows of R1-12 and the name, the 2 legacy rows (the husband's name only for Married; no
    // community since R1-141).
    // R1-93: and the row of the state of permanent residence. R1-142: and the OBC community.
    await expect(personal.locator('.rb-review-row')).toHaveCount(11);

    const contact = section(page, 'contact');
    await expect(rowValue(contact, 'Mobile number')).toHaveText('+91 98765 00001 For SMS alerts');
    await expect(rowValue(contact, 'Email ID')).toHaveText('ananya@example.test For e-mail alerts');
    await expect(contact.locator('input, select, textarea')).toHaveCount(0);
    await expect(contact.getByRole('link')).toHaveText(['Change mobile number', 'Change email ID']);
    await expect(contact.getByRole('link', { name: /^Edit/ })).toHaveCount(0);

    const address = section(page, 'address');
    await expect(rowValue(address, 'Permanent address')).toHaveText(
      '12/3 Station Road, Ushagram, Asansol (North), Paschim Bardhaman, West Bengal 713303',
    );
    await expect(rowValue(address, 'Address for communication')).toHaveText(
      'Same as the permanent address',
    );

    const html = await page.content();
    for (const [index, secret] of (await world.secretTexts()).entries()) {
      expect(html.includes(secret), `secret ${String(index)} is in the page`).toBe(false);
    }

    // V390: 1 column.
    await page.setViewportSize(V390);
    let before: { x: number; y: number } | undefined;
    for (const id of SECTIONS) {
      const box = await section(page, id).boundingBox();
      expect(box, id).not.toBeNull();
      if (box === null) continue;
      if (before !== undefined) {
        expect(box.x, id).toBe(before.x);
        expect(box.y, id).toBeGreaterThan(before.y);
      }
      before = { x: box.x, y: box.y };
    }
  });

  test('TC-R1-12-66 a new account has 1 of 5 sections complete', async ({ page, world }) => {
    await world.seedAccount(A2);
    await world.logIn(page, A2);
    await page.setViewportSize(V1280);
    await page.goto('/profile');

    const card = page.locator('.rb-profile-card');
    await expect(page.locator('.rb-inner-head .rb-badge')).toHaveText('1 of 5 sections complete');
    await expect(card.locator('progress')).toHaveAttribute('value', '1');

    const links = sectionLinks(page);
    await expect(links).toHaveCount(5);
    for (const [index, name] of LINK_NAMES.entries()) {
      const link = links.nth(index);
      const complete = name === 'Contact details';
      await expect(link).toHaveAccessibleName(complete ? `${name} (Complete)` : name);
      await expect(link.locator('svg')).toHaveCount(complete ? 1 : 0);
    }

    const edits: [(typeof SECTIONS)[number], string][] = [
      ['personal', 'Edit personal details'],
      ['address', 'Edit address'],
      ['education', 'Edit education'],
      ['languages', 'Edit language'],
    ];
    for (const [id, name] of edits) {
      const area = section(page, id);
      await expect(area.getByText('Not given').first(), id).toBeVisible();
      const edit = area.getByRole('link', { name, exact: true });
      await expect(edit).toBeVisible();
      await expect(edit).toHaveAttribute('href', `?edit=${id}#${id}`);
    }
    const personal = section(page, 'personal');
    await expect(rowValue(personal, "Candidate's name")).toContainText('SK. RAHAMAN');
    await expect(rowValue(personal, "Father's name")).toHaveText('Not given');
    await expect(rowValue(personal, 'Aadhaar number (optional)')).toContainText('Not given');
    await expect(personal.getByRole('link', { name: /^Remove/ })).toHaveCount(0);
    await expect(page.getByText('You can apply to open advertisements.')).toHaveCount(0);
  });
});
