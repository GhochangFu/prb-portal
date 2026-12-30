// The preview and the final submit of version 2 in the browser (R1-61): the submit with a pending
// profile (D5), the wording of declaration (d), the group "From your profile", and the long
// checklist (TC-R1-61-117 to -119, -131).
import { t } from '@prb/ui';
import type { Locator, Page } from '@playwright/test';
import { A1, AA1, AA2, AA3, spaced } from '../world';
import { DBW, SVC_H } from './apply-world';
import { P3 } from './drives-world';
import { T1, expect, test } from './upload-world';
import {
  CHECKS_V2_13,
  CHECKS_V2_15,
  CHECKS_V2_17,
  SI_PREVIEW,
  V2_PERSONAL,
  applicationRows,
  bothFiles,
  changePersonalByApi,
  checkboxes,
  draftD4,
  draftD4s,
  fillPreview,
  fullProfile,
  openPreview,
  putProfileSection,
  submitAndWait,
  submitButton,
} from './submit-world';
import { EDUCATION } from './layout-world';

function main(page: Page): Locator {
  return page.getByRole('main');
}

function declaration(page: Page): Locator {
  return main(page).locator('ol.rb-declare-list > li');
}

const NOT_SUBJECTED =
  'I have not been subjected to a criminal investigation involving moral turpitude.';
const SUBJECTED = 'I have been subjected to a criminal investigation involving moral turpitude.';

/** The labels and the values of the group "From your profile", as a map. */
async function profileRows(page: Page): Promise<Map<string, string>> {
  const pairs = await main(page)
    .locator('h3', { hasText: /^(From your profile|আপনার প্রোফাইল থেকে.*)$/ })
    .locator('xpath=following::dl[1]/div')
    .evaluateAll((rows) =>
      rows.map((row) => [
        row.querySelector('dt')?.textContent ?? '',
        row.querySelector('dd')?.textContent ?? '',
      ]),
    );
  return new Map(pairs.map(([label, value]) => [label ?? '', value ?? '']));
}

test.describe('the v2 preview and submit', () => {
  test.beforeEach(async ({ drives, page }) => {
    await drives.setClock(T1);
    await page.setViewportSize({ width: 1280, height: 900 });
  });

  test('TC-R1-61-117 submit with a pending profile', async ({
    page,
    world,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await drives.publishV2(DBW);
    const account = await world.seedAccount(A1);
    await world.seedOld(account.id);
    await world.logIn(page, A1);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, V2_PERSONAL)).status()).toBe(200);
    expect((await apply.save(page, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
    expect((await apply.save(page, 'education', 3, EDUCATION)).status()).toBe(200);
    await bothFiles(page, upload, DBW);

    await openPreview(page);
    await fillPreview(page);
    expect(await submitAndWait(page)).toBe(409);
    const notice = main(page).getByText(
      'Complete your profile before you submit. Missing: Personal details, Education.',
      { exact: true },
    );
    await expect(notice).toBeVisible();
    const link = main(page).getByRole('link', { name: 'Edit profile', exact: true });
    await expect(link).toHaveAttribute('href', '/profile');
    await expect(page.locator('body')).not.toContainText('WC24000001');
    expect(await applicationRows()).toHaveLength(0);

    // Follow the link, complete the profile, come back.
    await link.click();
    await expect(page).toHaveURL(/\/profile$/);
    await changePersonalByApi(page, { maritalStatus: 'unmarried' });
    await putProfileSection(page, 'education', (profile) => ({
      items: profile.education.map((item) => ({ ...item, marks: 60, grade: null })),
    }));
    await openPreview(page);
    const rows = await profileRows(page);
    expect(rows.get(t('en', 'profile.field.maritalStatus'))).toBe('Unmarried');
    await fillPreview(page);
    expect(await submitAndWait(page)).toBe(200);
    await expect(main(page).locator('.rb-id', { hasText: 'WC24000001' })).toBeVisible();
    expect(await applicationRows()).toHaveLength(1);
  });

  // The case "no answer on version 2 shows declaration.<set>.d.none" is not reachable in the
  // browser: criminal_case is required, so the preview does not open without it. The unit test
  // 'R1-61 P13 no answer shows the d.none text' in apps/portal/test/preview-profile.test.ts covers it.
  test('TC-R1-61-118 declaration (d) wording', async ({ page, drives, apply, upload }) => {
    test.setTimeout(120_000);
    await draftD4(page, drives, apply, upload, P3, 2);
    await openPreview(page);
    await expect(declaration(page).nth(3)).toHaveText(NOT_SUBJECTED);
    for (const item of await declaration(page).all()) {
      await expect(item).not.toContainText('have / have not');
    }

    // criminal_case Yes .
    const version = Number((await apply.draftRows(DBW))[0]?.version);
    expect(
      (
        await apply.save(page, 'personal', version, { ...V2_PERSONAL, criminal_case: true })
      ).status(),
    ).toBe(200);
    await openPreview(page);
    await expect(declaration(page).nth(3)).toHaveText(SUBJECTED);
    for (const item of await declaration(page).all()) {
      await expect(item).not.toContainText('have / have not');
    }
  });

  test('TC-R1-61-118 a version-1 draft shows the version-1 text', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(120_000);
    await draftD4(page, drives, apply, upload, P3);
    await drives.publishV2(DBW);
    await openPreview(page);
    await expect(declaration(page).nth(3)).toHaveText(t('en', 'declaration.constable2024.d'));
  });

  test('TC-R1-61-119 the profile values in the preview', async ({
    page,
    drives,
    apply,
    upload,
  }) => {
    test.setTimeout(150_000);
    await drives.publishV2(DBW);
    const account = await drives.cand(page, P3);
    await fullProfile(page);
    expect((await apply.draft(page)).status()).toBe(201);
    expect((await apply.save(page, 'personal', 1, V2_PERSONAL)).status()).toBe(200);
    expect((await apply.save(page, 'service', 2, SVC_H(3, 0, 0))).status()).toBe(200);
    expect((await apply.save(page, 'education', 3, EDUCATION)).status()).toBe(200);
    await bothFiles(page, upload, DBW);
    const mobile = `+91 ${account.mobile.slice(0, 5)} ${account.mobile.slice(5)}`;
    let english = new Map<string, string>();

    for (const lang of ['en', 'bn'] as const) {
      await openPreview(page, lang);
      const rows = await profileRows(page);
      const label = (key: Parameters<typeof t>[1]): string => t(lang, key);
      const value = (key: Parameters<typeof t>[1]): string => rows.get(label(key)) ?? '(missing)';
      expect(await main(page).locator('h3').allTextContents()).toContain(
        t(lang, 'preview.group.profile'),
      );
      if (lang === 'en') {
        expect(value('profile.field.name')).toBe('ANANYA MONDAL');
        expect(value('profile.field.dateOfBirth')).toBe('15 June 1998');
        expect(value('profile.field.fatherName')).toBe('SUBRATA MONDAL');
        expect(value('profile.field.motherName')).toBe('MITA MONDAL');
        expect(value('profile.field.gender')).toBe('Female');
        expect(value('frame.category')).toBe('Unreserved (UR)');
        expect(value('profile.field.maritalStatus')).toBe('Married');
        expect(value('profile.field.husbandName')).toBe('RAHUL DAS');
        expect(value('profile.field.religion')).toBe('Others (Sarna)');
        // R1-141: no row when the snapshot has no community.
        expect(rows.has(label('profile.field.community'))).toBe(false);
        expect(value('profile.field.mobile')).toBe(mobile);
        expect(value('profile.field.email')).toBe(account.email);
        const year = t('en', 'preview.profile.year');
        const roll = t('en', 'profile.field.rollNumber');
        expect(value('profile.education.level.madhyamik')).toBe(
          `West Bengal Board of Secondary Education, ${year}: 2011, ${roll}: 0412 1190 0087, ${t('en', 'profile.field.marks')}: 78.25%`,
        );
        expect(value('profile.education.level.higher_secondary')).toBe(
          `West Bengal Council of Higher Secondary Education, ${year}: 2013, ${t('en', 'profile.field.grade')}: A+`,
        );
        expect(value('preview.profile.languages')).toBe(
          'Bengali: Read, write and speak, Nepali: No',
        );
        english = rows;
        const text = [...rows.entries()].map(([k, v]) => `${k}: ${v}`).join('\n');
        expect(text).toContain('Ushagram');
        expect(text).toContain('713303');
        expect(text).toContain('Krishnanagar');
        expect(text).toContain('741101');
        expect(text).toContain('Asansol Junction');
        expect(text).toContain('Krishnanagar City Junction');
        expect(text).toContain('78.25');
        expect(text).toContain('A+');
        expect(text).toContain('Bengali');
      } else {
        // The labels are Bengali.
        for (const [key] of rows) expect(key).toMatch(/[ঀ-৿]/);
        expect(value('profile.field.maritalStatus')).toMatch(/[ঀ-৿]/);
      }
      // No Aadhaar value.
      const shown = await main(page).innerText();
      expect(shown).not.toMatch(/Aadhaar|আধার/i);
      for (const number of [AA1, AA2, AA3]) {
        expect(shown).not.toContain(number);
        expect(shown).not.toContain(spaced(number));
      }
    }

    // The values equal the stored profile snapshot after the submit.
    await openPreview(page);
    await fillPreview(page);
    expect(await submitAndWait(page)).toBe(200);
    const row = (await applicationRows())[0];
    const snapshot = row?.profile_snapshot as {
      personal: Record<string, unknown>;
      address: { permanent: Record<string, unknown>; communication: Record<string, unknown> };
      education: Record<string, unknown>[];
    };
    expect(snapshot.personal).toMatchObject({
      name: 'ANANYA MONDAL',
      maritalStatus: 'married',
      husbandName: 'RAHUL DAS',
      religion: 'other',
      religionOther: 'Sarna',
      community: null,
    });
    expect(snapshot.address.permanent).toMatchObject({ pinCode: '713303' });
    expect(snapshot.address.communication).toMatchObject({ pinCode: '741101' });
    expect(snapshot.education[0]).toMatchObject({ marks: 78.25, grade: null });
    expect(snapshot.education[1]).toMatchObject({ marks: null, grade: 'A+' });
    expect(JSON.stringify(snapshot)).not.toContain('aadhaar');
    // The values of the group equal the stored snapshot.
    const group = (key: Parameters<typeof t>[1]): string | undefined => english.get(t('en', key));
    const stored = snapshot as unknown as {
      personal: { name: string; fatherName: string; motherName: string };
      contact: { mobile: string; email: string };
      education: { board: string; year: number; rollNumber: string | null }[];
    };
    expect(group('profile.field.name')).toBe(stored.personal.name);
    expect(group('profile.field.fatherName')).toBe(stored.personal.fatherName);
    expect(group('profile.field.motherName')).toBe(stored.personal.motherName);
    expect(group('profile.field.mobile')).toBe(
      `+91 ${stored.contact.mobile.slice(0, 5)} ${stored.contact.mobile.slice(5)}`,
    );
    expect(group('profile.field.email')).toBe(stored.contact.email);
    const levels = [
      'profile.education.level.madhyamik',
      'profile.education.level.higher_secondary',
      'profile.education.level.graduation',
    ] as const;
    for (const [index, item] of stored.education.entries()) {
      const text = group(levels[index] ?? levels[0]) ?? '';
      expect(text).toContain(item.board);
      expect(text).toContain(`: ${String(item.year)}`);
      if (item.rollNumber !== null) expect(text).toContain(item.rollNumber);
    }
  });

  test('TC-R1-61-131 the v2 checklist', async ({ page, drives, apply, upload }) => {
    test.setTimeout(180_000);
    await draftD4(page, drives, apply, upload, P3, 2);
    await fullProfile(page);
    await openPreview(page);
    await expect(checkboxes(page)).toHaveCount(15);
    for (const [index, text] of CHECKS_V2_15.entries()) {
      await expect(checkboxes(page).nth(index), String(text)).toHaveAccessibleName(text);
    }
    await expect(main(page).getByText(/^My community is/)).toHaveCount(0);
    await expect(main(page).getByText(/^My registration and NCO no\./)).toHaveCount(0);

    // community Garwali and nco Yes with a number: 17 boxes, the 2 in their list places.
    await changePersonalByApi(page, { community: 'garwali' });
    const version = Number((await apply.draftRows(DBW))[0]?.version);
    expect(
      (
        await apply.save(page, 'service', version, {
          ...SVC_H(3, 0, 0),
          nco: true,
          nco_registration_no: 'NCO/123',
        })
      ).status(),
    ).toBe(200);
    await openPreview(page);
    await expect(checkboxes(page)).toHaveCount(17);
    for (const [index, text] of CHECKS_V2_17.entries()) {
      await expect(checkboxes(page).nth(index), String(text)).toHaveAccessibleName(text);
    }

    // Submit with 1 box not ticked: the checklist error, no application number.
    const boxes = await checkboxes(page).all();
    for (const box of boxes.slice(0, 16)) await box.check();
    await main(page).locator('#preview-declaration').check();
    await main(page).locator('#preview-place').fill('Kolkata');
    await submitButton(page).click();
    await expect(main(page).locator('.rb-errsum')).toBeFocused();
    await expect(main(page).locator('#preview-checklist-error')).toHaveText(
      'Tick each box of the checklist.',
    );
    await expect(
      main(page)
        .locator('.rb-errsum')
        .getByRole('link', { name: 'Tick each box of the checklist.' }),
    ).toHaveAttribute('href', '#preview-check-signature');
    expect(await applicationRows()).toHaveLength(0);
    await expect(page.locator('body')).not.toContainText('WC24000001');

    // wbp_si_2024: 13 boxes in the order of S2; no MSP, exempted or NCO box.
    await draftD4s(page, drives, apply, upload, P3, 2);
    await page.goto(SI_PREVIEW);
    await expect(checkboxes(page).first()).toBeVisible();
    await expect(checkboxes(page)).toHaveCount(13);
    for (const [index, text] of CHECKS_V2_13.entries()) {
      await expect(checkboxes(page).nth(index), String(text)).toHaveAccessibleName(text);
    }
    await expect(
      main(page)
        .locator('#preview-checklist')
        .getByText(/exempted|NCO|military|Sports Person/i),
    ).toHaveCount(0);
  });
});
