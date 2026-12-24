// LOOK (../../look.ts) for the condensed inner pages (R1-97 Task C8, TC-R1-97-77): the profile, the
// advertisements, the application pages and My applications, with full, empty and error states, a
// name of 100 letters and a drive name of 100 letters. The accounts, the drives and the files are
// synthetic.
import { t } from '@prb/ui';
import type { BrowserContext, Page } from '@playwright/test';
import { expectLook, type LookOptions } from '../../look';
import { withRows } from '../applications/applications-world';
import { P2, SVC_H, type Apply } from '../drives/apply-world';
import { T3, type CandValues, type Drives } from '../drives/drives-world';
import { DL, E_SUBMIT, L_NAME, expect, test, type Edit } from '../drives/edit-world';
import { EDUCATION, W, draftD1 } from '../drives/layout-world';
import { UD, docsDraft } from '../drives/legacy-world';
import {
  CONF,
  PREVIEW,
  V2_PERSONAL,
  bothFiles,
  checkboxes,
  draftD4,
  fullProfile,
  submitByRequest,
  submitted,
} from '../drives/submit-world';
import { DOCS, FILES_ORIGIN, P1, P7, T1, T_DOCS, type Upload } from '../drives/upload-world';
import { emptyA2 } from '../layout-a/world-a';
import { A2, AA1, ADDR1, ADDR2, EDU1, ORIGIN, type AccountInput } from '../world';
import { langPath } from './screens-world';

type Lang = 'en' | 'bn';

/** Names of 100 letters. */
const LONG = {
  candidate:
    'ANANYA RANI BANDYOPADHYAY MUKHOPADHYAY CHATTOPADHYAY GANGOPADHYAY BHATTACHARYYA CHAKRABORTY SENGUPTA',
  mother:
    'MITALI RANI BANDYOPADHYAY MUKHOPADHYAY CHATTOPADHYAY GANGOPADHYAY BHATTACHARYYA CHAKRABORTY SENGUPTA',
} as const;

/** The stored values that a Bengali page shows as the candidate or the file typed them. */
const STORED = [
  LONG.candidate,
  LONG.mother,
  'ANANYA MONDAL',
  'SUBRATA MONDAL',
  'MITA MONDAL',
  'RAHUL DAS',
  A2.name,
  ADDR1.line,
  ADDR1.pinCode,
  ADDR2.pinCode,
  ADDR1.postOffice,
  ADDR1.railwayStation,
  ADDR2.postOffice,
  ADDR2.railwayStation,
  ...EDU1.flatMap(({ board, rollNumber }) => [board, rollNumber ?? '']),
  'A+',
  'Sarna',
  // The signs of the 2 summaries, and the examples of a signature.
  'AS',
  'SR',
  'MD. ABC DEF',
  'Md. Abc Def',
  'ABC DEF',
  'Abc Def',
  'Kolkata',
].filter((value) => value !== '');

const KNOWN: NonNullable<LookOptions['known']> = {
  textButtons: '.rb-btn-tertiary',
  arrows: '.rb-select',
  textLinks: '.rb-breadcrumb a',
  // The text of the error summary is smaller on a computer (older than R1-97).
  hintLinks: '.rb-errsum a',
  ellipsis: '.rb-header-user-name',
  separators: '.rb-strip [aria-hidden="true"]',
  files: FILES_ORIGIN,
};

/** The contact values of the account, as the pages show them. */
function contactOf({ mobile, email }: Pick<AccountInput, 'mobile' | 'email'>): string[] {
  const [local = '', host = ''] = email.split('@');
  return [`+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`, email, `${local}@`, host];
}

/** The boxes that must have a border in High contrast, for each page. */
const BOXES = {
  profile: '.rb-profile-layout .rb-la-card, .rb-profile-layout .rb-secnav',
  drives: '.rb-drive-card, .rb-drive-card :is(.rb-rule-ok, .rb-rule-no, .rb-rule-unknown)',
  start: '.rb-start',
  step: '.rb-stepcard, .rb-sidecard',
  submitted: '.rb-submitted, .rb-sidecard',
  applications: 'main article',
  empty: '.rb-empty',
  notice: 'main .rb-notice',
} as const;

const APPLY = `/drives/${DL}/apply`;

interface Services {
  drives: Drives;
  apply: Apply;
  upload: Upload;
  edit: Edit;
}

async function look(
  context: BrowserContext,
  person: AccountInput,
  name: string,
  path: string,
  options: Pick<LookOptions, 'bordered' | 'morePaintsThan' | 'prepare'>,
): Promise<void> {
  await expectLook(
    context,
    {
      origin: ORIGIN,
      path: (lang) => langPath(path, lang),
      inverse: '.rb-submitted, .rb-secnav a[aria-current="true"]',
      known: { ...KNOWN, stored: [...STORED, ...contactOf(person)] },
      ...options,
    },
    name,
  );
}

/** Presses the button until the error summary shows, then puts the start of Tab at the top. */
function errorsOf(key: 'profile.save' | 'apply.saveContinue' | 'preview.submit') {
  return async (page: Page, lang: Lang): Promise<void> => {
    const summary = page.locator('main .rb-errsum');
    await expect(async () => {
      if (!(await summary.isVisible()))
        await page
          .getByRole('main')
          .getByRole('button', { name: t(lang, key), exact: true })
          .click();
      await expect(summary).toBeVisible({ timeout: 1000 });
    }).toPass();
    await expect(summary).toBeFocused();
    await page.evaluate(() => {
      document.body.tabIndex = -1;
      document.body.focus();
      document.body.removeAttribute('tabindex');
    });
  };
}

/** The candidate with the name of 100 letters at E_SUBMIT, and the drive with such a name. */
async function longNames(page: Page, { drives, edit }: Services): Promise<AccountInput> {
  expect(LONG.candidate).toHaveLength(100);
  expect(L_NAME.bn).toHaveLength(100);
  await edit.drive(DL);
  // The profile is saved at the real time: its education years are after the window of the drive.
  await drives.setClock('');
  const who: CandValues = { ...P1, name: LONG.candidate };
  const input = await drives.cand(page, who);
  await edit.moveTo(page, input, E_SUBMIT);
  return input;
}

/** The complete draft of that candidate on that drive. */
async function longDraft(page: Page, services: Services): Promise<AccountInput> {
  const { apply, upload } = services;
  const input = await longNames(page, services);
  expect((await apply.draft(page, DL)).status()).toBe(201);
  for (const [index, [section, values]] of (
    [
      ['personal', V2_PERSONAL],
      ['service', SVC_H(3, 0, 0)],
      ['education', EDUCATION],
    ] as const
  ).entries()) {
    const saved = await apply.save(page, section, index + 1, values, DL);
    expect(saved.status(), `${section}: ${await saved.text()}`).toBe(200);
  }
  await bothFiles(page, upload, DL);
  return input;
}

test.describe('the look of the condensed inner pages', () => {
  test.beforeEach(async ({ drives }) => {
    test.setTimeout(420_000);
    await drives.seedD4();
    await drives.setClock(T1);
  });

  test('TC-R1-97-77 LOOK(profile), full with names of 100 letters', async ({
    page,
    context,
    world,
    drives,
  }) => {
    expect(LONG.mother).toHaveLength(100);
    const input = await drives.cand(page, { ...P1, name: LONG.candidate });
    await fullProfile(page, { motherName: LONG.mother });
    const profile = (await (await page.request.get('/candidate/v1/profile')).json()) as {
      version: number;
    };
    const saved = await world.api(page).put('aadhaar', { version: profile.version, aadhaar: AA1 });
    expect(saved.status()).toBe(200);
    await look(context, input, 'profile full', '/profile', { bordered: BOXES.profile });
  });

  test('TC-R1-97-77 LOOK(profile), empty', async ({ page, context, world }) => {
    await emptyA2(page, world);
    await look(context, A2, 'profile empty', '/profile', { bordered: BOXES.profile });
  });

  for (const section of ['personal', 'address', 'education'] as const) {
    test(`TC-R1-97-77 LOOK(profile), the form ${section} with errors`, async ({
      page,
      context,
      world,
    }) => {
      await emptyA2(page, world);
      await look(context, A2, `profile ${section}`, `/profile?edit=${section}`, {
        bordered: `${BOXES.profile}, .rb-errsum`,
        prepare: async (shown, lang) => {
          // The education has no fields before the first qualification.
          const add = shown.getByRole('button', { name: t(lang, 'profile.education.add') });
          if (section === 'education')
            await expect(async () => {
              if ((await shown.locator('main form fieldset').count()) === 0) await add.click();
              await expect(shown.locator('main form fieldset')).toHaveCount(1, { timeout: 1000 });
            }).toPass();
          await errorsOf('profile.save')(shown, lang);
        },
      });
    });
  }

  test('TC-R1-97-77 LOOK(advertisements), the candidate can apply', async ({
    page,
    context,
    drives,
  }) => {
    const input = await drives.cand(page, P1);
    await look(context, input, 'drives', '/drives', { bordered: BOXES.drives });
  });

  test('TC-R1-97-77 LOOK(advertisements), the candidate cannot apply', async ({
    page,
    context,
    drives,
  }) => {
    const input = await drives.cand(page, P2);
    await look(context, input, 'drives cannot', '/drives', {
      bordered: `${BOXES.drives}, ${BOXES.notice}`,
    });
  });

  test('TC-R1-97-77 LOOK(advertisements), the profile is not complete', async ({
    page,
    context,
    drives,
  }) => {
    const input = await drives.cand(page, { ...P1, sections: ['personal'] });
    await look(context, input, 'drives incomplete', '/drives', {
      bordered: `${BOXES.drives}, ${BOXES.notice}`,
    });
  });

  test('TC-R1-97-77 LOOK(advertisements), no open drive', async ({
    page,
    context,
    world,
    drives,
  }) => {
    await drives.setClock(T3);
    await emptyA2(page, world);
    // The page has only the h1 and the h2. In High contrast the 2 texts have the same colours, which
    // is 1 entry of the check.
    await look(context, A2, 'drives none', '/drives', { bordered: BOXES.empty, morePaintsThan: 0 });
  });

  test('TC-R1-97-77 LOOK(advertisements, start page), names of 100 letters', async ({
    page,
    context,
    drives,
    apply,
    upload,
    edit,
  }) => {
    const input = await longNames(page, { drives, apply, upload, edit });
    await look(context, input, 'drives long', '/drives', { bordered: BOXES.drives });
    await look(context, input, 'start long', APPLY, { bordered: BOXES.start });
  });

  test('TC-R1-97-77 LOOK(start page), the candidate cannot apply', async ({
    page,
    context,
    drives,
  }) => {
    const input = await drives.cand(page, P2);
    await look(context, input, 'start cannot', W, { bordered: `${BOXES.start}, ${BOXES.notice}` });
  });

  test('TC-R1-97-77 LOOK(step), a step with errors', async ({ page, context, drives, apply }) => {
    const input = await draftD1(page, drives, apply);
    await look(context, input, 'step errors', `${W}?section=service`, {
      bordered: `${BOXES.step}, .rb-errsum`,
      prepare: errorsOf('apply.saveContinue'),
    });
  });

  test('TC-R1-97-77 LOOK(documents), documents are missing', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    await drives.setClock(T_DOCS);
    const service = { service_group: 'N', nco: false, msp: false };
    const input = await docsDraft(page, drives, apply, upload, P7, service);
    await look(context, input, `documents ${DOCS}`, UD, {
      bordered: `${BOXES.step}, .rb-upload-card, .rb-errsum`,
      prepare: errorsOf('apply.saveContinue'),
    });
  });

  test('TC-R1-97-77 LOOK(preview), nothing is ticked', async ({
    page,
    context,
    drives,
    apply,
    upload,
  }) => {
    const input = await draftD4(page, drives, apply, upload);
    await look(context, input, 'preview errors', PREVIEW, {
      bordered: `${BOXES.step}, .rb-errsum`,
      prepare: errorsOf('preview.submit'),
    });
  });

  test('TC-R1-97-77 LOOK(submitted), fee due', async ({ page, context, drives, apply, upload }) => {
    const input = await submitted(page, drives, apply, upload);
    await look(context, input, 'submitted due', CONF, { bordered: BOXES.submitted });
  });

  test('TC-R1-97-77 LOOK(steps to My applications), names of 100 letters', async ({
    page,
    context,
    drives,
    apply,
    upload,
    apps,
    edit,
  }) => {
    test.setTimeout(900_000);
    const input = await longDraft(page, { drives, apply, upload, edit });
    await look(context, input, 'step long', `${APPLY}?section=personal`, { bordered: BOXES.step });
    await look(context, input, 'documents long', `${APPLY}?section=uploads`, {
      bordered: `${BOXES.step}, .rb-upload-card`,
    });
    await look(context, input, 'preview long', `${APPLY}?section=preview`, {
      bordered: BOXES.step,
      prepare: async (shown) => {
        await expect(checkboxes(shown).first()).toBeVisible();
      },
    });
    await submitByRequest(page, DL);
    await look(context, input, 'submitted long', `${APPLY}?section=submitted`, {
      bordered: BOXES.submitted,
    });
    await apps.copy();
    await look(context, input, 'applications long', '/applications', {
      bordered: BOXES.applications,
    });
  });

  test('TC-R1-97-77 LOOK(My applications), each state', async ({ page, context, drives, apps }) => {
    const { id, input } = await withRows(page, drives, apps, P1);
    await apps.seedRow(id, {
      drive: 'kp_si_2023',
      applicationId: 9,
      applicationNo: 'KS23000009',
      state: 'held',
      paymentState: 'not_required',
    });
    await look(context, input, 'applications', '/applications', { bordered: BOXES.applications });
  });

  test('TC-R1-97-77 LOOK(My applications), empty', async ({ page, context, drives }) => {
    const input = await drives.cand(page, P1);
    await look(context, input, 'applications empty', '/applications', { bordered: BOXES.empty });
  });
});
