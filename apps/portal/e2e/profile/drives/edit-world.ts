// The world of the edit tests in the browser (R1-22): the fixture `edit` on the fixture `apps` of
// ../applications/applications-world.ts (with `world`, `drives`, `apply` and `upload`). It records
// and publishes the synthetic drives of the test-case file (planner decision P23): t_edit_2024
// (D_E), t_edit2_2024 (D_E2, 2 edits) and t_noedit_2024 (D_N, no edit window). Each is a copy of
// wbp_cons_2024 v2 (the fields govt_employed and govt_organisation) with each fee row of an online
// total of 0, its own names and each date 4 years before, so the drive list of the other tests
// (T1, T2, the real time) does not show it. No file of drives/ changes. The accounts E1 and E2 have
// the invented values of the test-case file. Each application is submitted at E_SUBMIT (in the
// application window of 2020); then the clock moves to E_MID (in the edit window) and the account
// logs in again. The OTP codes are read from the message file of the fake SMS adapter and the
// memory e-mail adapter (owner answer Q5 (b): 1 code by SMS and 1 code by e-mail). The test data
// is synthetic.
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, parseConnectionUrl } from '@prb/audit';
import { DEFAULT_DRIVES_ROOT, recordDriveConfig } from '@prb/drive-config';
import { editedVersionFiles, publishForTest } from '@prb/drive-config/test-support';
import { testPassword } from '@prb/testing';
import { t, type Lang } from '@prb/ui';
import { expect, type Locator, type Page } from '@playwright/test';
import { test as base } from '../applications/applications-world';
import { readState } from '../state';
import {
  ADDR1,
  EDU3,
  LANG1,
  ORIGIN,
  PERS1,
  addressBody,
  type AccountInput,
  type Row,
  type SentMessage,
} from '../world';
import { SVC_H } from './apply-world';
import { EDUCATION } from './layout-world';
import { asAdmin, bothFiles, submitByRequest } from './submit-world';

export { expect };

// The drives of the test-case file.
export const DE = 't_edit_2024';
export const DE2 = 't_edit2_2024';
export const DN = 't_noedit_2024';
/** The drive with a name of 100 letters (R1-97). */
export const DL = 't_long_2024';
/** The drive with the document `caste_cert` for the categories O, C and T (R1-85). */
export const DD = 't_editdoc_2024';
type EditDrive = typeof DE | typeof DE2 | typeof DN | typeof DL | typeof DD;

export const E_NAME = 'Edit test drive 2020';
/** The names of DL: 100 letters each. */
export const L_NAME = {
  en: 'Test recruitment of Constables and Lady Constables in the Armed and Unarmed Branches of Police, 2020',
  bn: 'পুলিশের সশস্ত্র ও নিরস্ত্র শাখায় কনস্টেবল এবং লেডি কনস্টেবল পদে নিয়োগের পরীক্ষামূলক বিজ্ঞপ্তি ২০২০',
} as const;
/** The application number of the first application of DE (the prefix TE, the year 2020). */
export const NUMBER = 'TE200000001';
/** The first application number of DN (the prefix of t_noedit_2024 is TN). */
export const DN_NUMBER = 'TN200000001';

// The clock values (UTC) of the test-case file, 4 years before (planner decision P23).
export const E_SUBMIT = '2020-03-10T06:30:00.000Z';
export const E_BEFORE = '2020-04-07T18:29:59.999Z';
export const E_MID = '2020-04-10T06:30:00.000Z';
export const E_AFTER = '2020-04-14T18:30:00.000Z';

/** The ISO time `seconds` after `iso`. */
export function plus(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString();
}

export const MA = '/applications';

/** The edit page WE of a drive. */
export function WE(code: string = DE): string {
  return `/drives/${code}/apply?section=edit`;
}

/** The route EV (GET) and E (POST) of a drive. */
export function EDIT_API(code: string = DE): string {
  return `/candidate/v1/drives/${code}/application/edit`;
}

// The editable fields of D_E and the category pairs CC.
const EDIT_FIELDS = ['category', 'service_years', 'class_x_year', 'govt_organisation'];
const CC = [
  { from: 'G', to: ['O', 'C', 'T'] },
  { from: 'O', to: ['G', 'C', 'T'] },
];

/** An account of the test-case file. */
export interface Person {
  name: string;
  dob: string;
  gender: 'male' | 'female';
  category: 'UR' | 'OBC';
  mobile: string;
  email: string;
  /** The service group of the application: Home Guard with 3 years, or none. */
  service: 'H' | 'N';
}

export const E1: Person = {
  name: 'RITWIK SAHA',
  dob: '1996-02-20',
  gender: 'male',
  category: 'UR',
  mobile: '9876620001',
  email: 'e1@example.test',
  service: 'H',
};
/** 31 years on the age reference date 2020-01-01: OBC is eligible, General is not. */
export const E2: Person = {
  name: 'MOUMITA PAL',
  dob: '1988-06-15',
  gender: 'female',
  category: 'OBC',
  mobile: '9876620002',
  email: 'e2@example.test',
  service: 'N',
};

export interface Edit {
  /** Records and publishes the drive (a second call records nothing). */
  drive(code: EditDrive): Promise<void>;
  /** A new account of the person, a draft of all sections with the 2 files, submitted at
   *  E_SUBMIT; then the clock E_MID and a new log-in. */
  submitted(page: Page, who: Person, code?: string): Promise<AccountInput>;
  /** Sets the test clock of the services. */
  setClock(iso: string): Promise<void>;
  /** Sets the clock and logs the account in again. */
  moveTo(page: Page, input: AccountInput, iso: string): Promise<void>;
  /** runSummaryCopy: the outbox rows go to the summary of "My applications". */
  copy(): Promise<void>;
  /** The number of lines of the message file. */
  messageCount(): Promise<number>;
  /** The code of the last OTP message of the channel (default the SMS) to the person after
   *  `before` messages (default: after the last code of the channel that this function gave).
   *  Waits for the message. */
  code(who: Person, before?: number, channel?: OtpChannel): Promise<string>;
  /** The codes of the SMS and of the e-mail after `before` messages. */
  codes(who: Person, before?: number): Promise<Record<OtpChannel, string>>;
  /** The number of OTP messages of the channel (default the SMS) to the person after `before`
   *  messages. */
  otpMessages(who: Person, before: number, channel?: OtpChannel): Promise<number>;
  /** The application_edit rows of the drive database. */
  editRows(code: string): Promise<Row[]>;
  /** 1 saved edit through the API (EO, EOV, EV, E), as another window does. */
  editByRequest(
    page: Page,
    who: Person,
    changes: Record<string, unknown>,
    code?: string,
  ): Promise<void>;
}

type JsonObject = Record<string, unknown>;

interface FeeRow {
  applicationFee: number;
  processingCharge: number;
  channels: Record<string, number>;
}

export const NAMES: Record<EditDrive, { en: string; bn: string }> = {
  [DE]: { en: E_NAME, bn: 'সংশোধন পরীক্ষামূলক ড্রাইভ ২০২০' },
  [DE2]: { en: 'Edit test drive 2020 (2 edits)', bn: 'সংশোধন পরীক্ষামূলক ড্রাইভ ২০২০ (২ বার)' },
  [DN]: { en: 'No-edit test drive 2020', bn: 'সংশোধন ছাড়া পরীক্ষামূলক ড্রাইভ ২০২০' },
  [DL]: L_NAME,
  [DD]: {
    en: 'Edit test drive 2020 (document)',
    bn: 'সংশোধন পরীক্ষামূলক ড্রাইভ ২০২০ (নথি)',
  },
};

/** The document of DD: an application of the category G does not need it. */
export const CASTE_CERT = {
  id: 'caste_cert',
  label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
  requiredIf: { op: 'in', field: 'category', values: ['O', 'C', 'T'] },
};

function editWindowOf(code: EditDrive): JsonObject | undefined {
  if (code === DN) return undefined;
  return {
    opensAt: '2020-04-08T00:00:00+05:30',
    closesAt: '2020-04-14T23:59:59+05:30',
    maxEdits: code === DE2 ? 2 : 1,
    fields: [...EDIT_FIELDS],
    categoryChanges: CC.map((pair) => ({ from: pair.from, to: [...pair.to] })),
  };
}

// The dates of wbp_cons_2024 v2, 4 years before.
function moveDates(config: JsonObject, code: EditDrive): void {
  config.opensAt = '2020-03-07T00:00:01+05:30';
  config.closesAt = '2020-04-05T23:59:59+05:30';
  config.ageReferenceDate = '2020-01-01';
  const rules = config.rules as {
    age: { referenceDate: string };
    eligibility: { rules: { id: string; check: { value?: unknown } }[] };
  };
  rules.age.referenceDate = '2020-01-01';
  for (const rule of rules.eligibility.rules) {
    if (rule.id === 'msp_from_min') rule.check.value = '2017-01-01';
    if (rule.id === 'msp_to_max') rule.check.value = '2020-01-01';
  }
  const window = editWindowOf(code);
  if (window === undefined) Reflect.deleteProperty(config, 'editWindow');
  else config.editWindow = window;
}

// The files of version 1 of the drive: a copy of wbp_cons_2024 v2 with the dates, the names, the
// fee rows of 0 and the edit window.
async function editFiles(code: EditDrive): Promise<ReturnType<typeof editedVersionFiles>> {
  const root = await mkdtemp(join(tmpdir(), 'prb-e2e-edit-'));
  try {
    const folder = join(root, code);
    await mkdir(folder);
    const source = join(DEFAULT_DRIVES_ROOT, 'wbp_cons_2024');
    const config = JSON.parse(await readFile(join(source, 'v2.json'), 'utf8')) as JsonObject;
    config.driveCode = code;
    config.version = 1;
    const candidates = JSON.parse(
      await readFile(join(source, 'v2.candidates.json'), 'utf8'),
    ) as JsonObject;
    candidates.driveCode = code;
    await writeFile(join(folder, 'v1.json'), JSON.stringify(config));
    await writeFile(join(folder, 'v1.candidates.json'), JSON.stringify(candidates));
    // The candidates name open points: the list goes in the root too.
    await copyFile(join(DEFAULT_DRIVES_ROOT, 'open-points.json'), join(root, 'open-points.json'));
    return editedVersionFiles({
      root,
      driveCode: code,
      version: 1,
      edit: (edited) => {
        moveDates(edited, code);
        edited.names = { ...NAMES[code] };
        if (code === DD) (edited.rules as JsonObject).documents = [CASTE_CERT];
        const fee = (edited.rules as { fee: { rows: FeeRow[] } }).fee;
        for (const row of fee.rows) {
          row.applicationFee = 0;
          row.processingCharge = 0;
          row.channels.online = 0;
        }
      },
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

function setting(name: string): string {
  const value = readState()?.env[name];
  if (value === undefined || value === '') throw new Error(`${name} is not set`);
  return value;
}

const CODE_PATTERN = /\b([0-9]{6})\b/;
const MESSAGE_LIMIT_MS = 15_000;
const MESSAGE_STEP_MS = 100;

/** The 2 OTP channels of the edit. */
export type OtpChannel = 'sms' | 'email';

/** The address of a message of the channel to the person. */
function addressOf(who: Person, channel: OtpChannel): string {
  return channel === 'sms' ? `+91${who.mobile}` : who.email;
}

/** An OTP message of the channel to the person. */
function isOtpTo(item: SentMessage, who: Person, channel: OtpChannel): boolean {
  return (
    item.channel === channel && item.to === addressOf(who, channel) && CODE_PATTERN.test(item.text)
  );
}

export const test = base.extend<{ edit: Edit }>({
  edit: async ({ world, drives, apply, upload, apps }, use) => {
    // The apply fixture removed the application rows; the edit records of a test go too.
    for (const code of [DE, DE2, DN, DD]) {
      const database = `prb_drive_${code}`;
      const found = await asAdmin('postgres', (c) =>
        c.query('select 1 from pg_database where datname = $1', [database]),
      );
      if (found.rowCount === 0) continue;
      await asAdmin(database, async (c) => {
        await c.query('set session_replication_role = replica');
        await c.query('delete from public.application_edit');
      });
    }
    // The message count after the last code of each channel that `code` gave.
    const marks: Record<OtpChannel, number> = { sms: 0, email: 0 };
    const messages = async (): Promise<SentMessage[]> => world.messages();

    const edit: Edit = {
      async drive(code) {
        const url = setting('PRB_E2E_MIGRATOR_URL');
        const result = await recordDriveConfig({
          files: await editFiles(code),
          actor: 'staff-0001',
          reason: 'R1-22 e2e seed',
          url,
        });
        if (!result.ok) throw new Error(`record ${code}: ${result.code}`);
        const db = openDatabase<unknown>(parseConnectionUrl(url), 1);
        try {
          await publishForTest(db, { driveCode: code, version: 1 });
        } finally {
          await db.destroy();
        }
      },
      async submitted(page, who, code = DE) {
        // The profile at the real time (the education years of EDU1 are after 2020), then the
        // draft and the submit at E_SUBMIT.
        await drives.setClock('');
        const input: AccountInput = {
          name: who.name,
          dateOfBirth: who.dob,
          mobile: who.mobile,
          email: who.email,
          password: testPassword('candidate'),
        };
        await world.seedAccount(input);
        await world.logIn(page, input);
        const profile: [string, Record<string, unknown>][] = [
          [
            'personal',
            {
              ...PERS1,
              fatherName: 'ASHOK SAHA',
              motherName: 'RINA SAHA',
              gender: who.gender,
              category: who.category,
            },
          ],
          ['address', addressBody(ADDR1)],
          ['education', { items: EDU3 }],
          ['languages', { items: LANG1 }],
        ];
        const api = world.api(page);
        for (const [version, [section, body]] of profile.entries()) {
          const res = await api.put(section as 'personal', { version, ...body });
          if (res.status() !== 200) {
            throw new Error(`profile: ${section} gives ${String(res.status())}`);
          }
        }
        await edit.moveTo(page, input, E_SUBMIT);
        const started = await apply.draft(page, code);
        if (started.status() !== 201) throw new Error(`draft: ${String(started.status())}`);
        const sections: [string, Record<string, unknown>][] = [
          [
            'personal',
            { govt_employed: true, govt_organisation: 'Kolkata Police', criminal_case: false },
          ],
          [
            'service',
            who.service === 'H' ? SVC_H(3, 0, 0) : { service_group: 'N', nco: false, msp: false },
          ],
          ['education', EDUCATION],
        ];
        for (const [index, [section, values]] of sections.entries()) {
          const res = await apply.save(page, section, index + 1, values, code);
          if (res.status() !== 200) {
            throw new Error(`section ${section}: ${String(res.status())} ${await res.text()}`);
          }
        }
        await bothFiles(page, upload, code);
        await submitByRequest(page, code);
        await edit.moveTo(page, input, E_MID);
        const count = await edit.messageCount();
        marks.sms = count;
        marks.email = count;
        return input;
      },
      setClock: (iso) => drives.setClock(iso),
      async moveTo(page, input, iso) {
        await drives.setClock(iso);
        await world.logIn(page, input);
      },
      copy: () => apps.copy(),
      async messageCount() {
        return (await messages()).length;
      },
      async code(who, before, channel = 'sms') {
        const from = before ?? marks[channel];
        const end = Date.now() + MESSAGE_LIMIT_MS;
        for (;;) {
          const all = await messages();
          let index = -1;
          all.forEach((item, at) => {
            if (at >= from && isOtpTo(item, who, channel)) index = at;
          });
          const found = index < 0 ? undefined : CODE_PATTERN.exec(all[index]?.text ?? '')?.[1];
          if (found !== undefined) {
            marks[channel] = index + 1;
            return found;
          }
          if (Date.now() > end) throw new Error(`no ${channel} OTP message for the recipient`);
          await new Promise((resolve) => setTimeout(resolve, MESSAGE_STEP_MS));
        }
      },
      async codes(who, before) {
        return {
          sms: await edit.code(who, before, 'sms'),
          email: await edit.code(who, before, 'email'),
        };
      },
      async otpMessages(who, before, channel = 'sms') {
        return (await messages()).slice(before).filter((item) => isOtpTo(item, who, channel))
          .length;
      },
      editRows: (code) =>
        asAdmin(`prb_drive_${code}`, async (c) => {
          const result = await c.query<Row>('select * from public.application_edit order by id');
          return result.rows;
        }),
      async editByRequest(page, who, changes, code = DE) {
        const before = await edit.messageCount();
        const headers = { origin: ORIGIN };
        const sent = await page.request.post(`${EDIT_API(code)}/otp`, { headers, data: {} });
        if (sent.status() !== 202) throw new Error(`EO: ${String(sent.status())}`);
        const codes = await edit.codes(who, before);
        const tokens: Partial<Record<OtpChannel, string>> = {};
        for (const channel of ['sms', 'email'] as const) {
          const verified = await page.request.post(`${EDIT_API(code)}/otp/verify`, {
            headers,
            data: { channel, code: codes[channel] },
          });
          if (verified.status() !== 200) throw new Error(`EOV: ${String(verified.status())}`);
          tokens[channel] = (
            (await verified.json()) as { verificationToken: string }
          ).verificationToken;
        }
        const view = (await (await page.request.get(EDIT_API(code))).json()) as { version: number };
        const saved = await page.request.post(EDIT_API(code), {
          headers,
          data: {
            version: view.version,
            changes,
            smsToken: tokens.sms,
            emailToken: tokens.email,
          },
        });
        if (saved.status() !== 200) throw new Error(`E: ${String(saved.status())}`);
      },
    };
    await use(edit);
  },
});

// The locators and actions of the edit page.

export function main(page: Page): Locator {
  return page.getByRole('main');
}

/** The h2 of the edit panel. */
export function heading(page: Page, lang: Lang = 'en'): Locator {
  return main(page).getByRole('heading', { level: 2, name: t(lang, 'edit.title'), exact: true });
}

export function sendButton(page: Page, lang: Lang = 'en'): Locator {
  return main(page).getByRole('button', { name: t(lang, 'edit.sendOtp'), exact: true });
}

export function saveButton(page: Page, lang: Lang = 'en'): Locator {
  return main(page).getByRole('button', { name: t(lang, 'edit.save'), exact: true });
}

/** The 6 boxes of the OTP field of the channel (default the SMS). */
export function otpBoxes(page: Page, channel: OtpChannel = 'sms'): Locator {
  return main(page).locator(`input[name="${channel === 'sms' ? 'edit-otp' : 'edit-otp-email'}"]`);
}

/** Types the 6 digits in box 1 of the field of the channel: each digit moves the focus to the
 *  next box. */
export async function typeOtp(
  page: Page,
  code: string,
  channel: OtpChannel = 'sms',
): Promise<void> {
  await otpBoxes(page, channel).first().click();
  await page.keyboard.type(code);
}

/** Types the code of the SMS and the code of the e-mail in their fields. */
export async function typeCodes(page: Page, codes: Record<OtpChannel, string>): Promise<void> {
  await typeOtp(page, codes.sms, 'sms');
  await typeOtp(page, codes.email, 'email');
}

/** Another code of 6 digits: each digit + 1. */
export function wrongCode(code: string): string {
  return code.replace(/[0-9]/g, (digit) => String((Number(digit) + 1) % 10));
}

/** The notice of the edit panel (the saved text and each refusal that is not of the code). */
export function editNotice(page: Page): Locator {
  return page.locator('#rb-edit-notice');
}

/** The state text of the edit panel. */
export function editState(page: Page, text: string | RegExp): Locator {
  const panel = main(page).locator('section[aria-labelledby="rb-edit-title"]');
  return typeof text === 'string' ? panel.getByText(text, { exact: true }) : panel.getByText(text);
}

/** The text value of a row of the read-only answers. */
export function answerOf(page: Page, label: string): Locator {
  return main(page)
    .locator('.rb-review-row')
    .filter({
      // The dt of the row has exactly the label (no RegExp from a text: SAST rule).
      has: page.locator('dt').getByText(label, { exact: true }),
    })
    .locator('dd');
}

/** The link "Edit the application" of "My applications" (its name has the drive name too). */
export function editLinkOf(page: Page): Locator {
  return main(page).getByRole('link', { name: /^Edit the application/ });
}

/** The distinct names of the inputs of main, sorted (the radios of 1 field share 1 name). */
export async function namedFields(page: Page): Promise<string[]> {
  const names = await main(page)
    .locator('input[name], select[name], textarea[name]')
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('name') ?? ''));
  return [...new Set(names)].sort();
}

/** The paths of the POST requests of the page from now on. */
export function postsTo(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') paths.push(new URL(request.url()).pathname);
  });
  return paths;
}

/** Opens the edit page (in the language) and waits until the heading has the focus (the page is
 *  then hydrated). */
export async function openEdit(
  page: Page,
  lang: Lang = 'en',
  code: string = DE,
  focused = true,
): Promise<void> {
  await page.goto(`${lang === 'bn' ? '/bn' : ''}${WE(code)}`);
  if (focused) await expect(heading(page, lang)).toBeFocused();
  else await expect(heading(page, lang)).toBeVisible();
}
