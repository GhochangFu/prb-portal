// @vitest-environment jsdom
// The content of the inner pages does not change when their layout changes (R1-97 package C,
// TC-R1-97-59). The fixed lists in baseline/r1-97-content are the content of head a38c0352: the
// headings, texts, fields, links and buttons of each page in its states, in order, in 2 languages.
// R1_97_RECORD=1 writes the lists again: use it only for a change of the content that the project
// owner approved, and examine the diff by hand. The values are synthetic.
import { R1_153_REMOVED } from '../../../packages/ui/test/support/i18n-later.js';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DraftDocument, DraftFile, DraftView } from '@prb/application/form';
import type { DriveListItem } from '@prb/eligibility';
import type { ProfileView } from '@prb/profile';
import type { ApplicationListItem } from '@prb/summary/applications-response';
import { formatDate, formatNumber, languageHref, t, type Lang, type MessageKey } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADDRESS_WB, declaredBoth, draftView, driveItem } from './apply-fixtures.js';
import { comparable, contentListOf } from './content-list.js';

vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`redirect ${url}`);
  },
  notFound: () => {
    throw new Error('not found');
  },
}));
vi.mock('../lib/candidate-api.client.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadFileLink: vi.fn(),
  loadMasters: vi.fn(),
  probePdf: vi.fn(),
}));

const client = await import('../lib/candidate-api.client.js');
const { ProfileScreen } = await import('../components/profile/ProfileScreen.js');
const { DrivesScreen } = await import('../components/drives/DrivesScreen.js');
const { ApplyScreen } = await import('../components/apply/ApplyScreen.js');
const { ProfileNeededPanel, StartPanel, UnavailablePanel } =
  await import('../components/apply/StartPanel.js');
const { ApplicationsScreen } = await import('../components/applications/ApplicationsScreen.js');

const RECORD = process.env.R1_97_RECORD === '1';
// Vitest runs in apps/portal.
const FOLDER = join(process.cwd(), 'test/baseline/r1-97-content');
const ROOT = join(process.cwd(), '../..');
const LANGS: readonly Lang[] = ['en', 'bn'];

/** A state of a page: its name, its element and an action before the list is made. */
interface PageState {
  readonly name: string;
  readonly element: (lang: Lang) => ReactElement;
  /** Sends the first form with its values: the error texts are in the list. */
  readonly send?: boolean;
}

// ---------- The profile ----------

const PROFILE: ProfileView = {
  version: 7,
  personal: {
    name: 'ANANYA MONDAL',
    dateOfBirth: '2003-08-14',
    fatherName: 'SUBRATA MONDAL',
    motherName: 'MITA MONDAL',
    gender: 'female',
    category: 'OBC',
    maritalStatus: 'married',
    husbandName: 'RAHUL DAS',
    religion: 'other',
    religionOther: 'Sarna',
    community: null,
    obcCommunity: 'kurmi',
  },
  contact: { mobile: '9876500001', email: 'ananya@example.test' },
  aadhaar: { last4: '2346' },
  address: { permanent: ADDRESS_WB, communicationSameAsPermanent: true, communication: null },
  permanentState: ADDRESS_WB.state,
  education: [
    {
      level: 'madhyamik',
      board: 'WBBSE',
      year: 2019,
      rollNumber: '0412 1190 0087',
      marks: 78.25,
      grade: null,
    },
    {
      level: 'higher_secondary',
      board: 'WBCHSE',
      year: 2021,
      rollNumber: null,
      marks: null,
      grade: 'A+',
    },
  ],
  languages: [
    { language: 'bengali', ability: 'read_write_speak' },
    { language: 'nepali', ability: 'none' },
  ],
  completeSections: ['personal', 'contact', 'address', 'education', 'languages'],
  pendingSections: [],
};
const NEW_PROFILE: ProfileView = {
  ...PROFILE,
  version: 0,
  personal: {
    ...PROFILE.personal,
    fatherName: null,
    motherName: null,
    gender: null,
    category: null,
    maritalStatus: null,
    husbandName: null,
    religion: null,
    religionOther: null,
  },
  aadhaar: null,
  address: null,
  permanentState: null,
  education: [],
  languages: [],
  completeSections: ['contact'],
};
const PENDING_PROFILE: ProfileView = {
  ...PROFILE,
  personal: { ...PROFILE.personal, category: 'EWS', maritalStatus: null, husbandName: null },
  aadhaar: { unreadable: true },
  pendingSections: ['personal'],
};

function profile(view: ProfileView, extra: Record<string, unknown> = {}) {
  return (lang: Lang): ReactElement =>
    createElement(ProfileScreen, {
      lang,
      profile: view,
      registrationNumber: 'WBPRB26R0000001',
      ...extra,
    });
}

// ---------- The advertisements ----------

const NOT_ELIGIBLE: DriveListItem['eligibility'] = {
  overall: 'not_eligible',
  missingSections: [],
  rules: [
    {
      ruleId: 'age',
      outcome: 'does_not_meet',
      reason: 'over_age',
      text: { en: 'Age on 1 January 2024: 18 to 30 years', bn: '১ জানুয়ারি ২০২৪ তারিখে বয়স' },
      value: { en: 'You are 38 years', bn: 'আপনার বয়স ৩৮ বছর' },
    },
    {
      ruleId: 'post_gender',
      outcome: 'unknown',
      reason: 'depends_on_form',
      text: { en: 'The post fits your gender', bn: 'পদটি আপনার লিঙ্গের সঙ্গে মেলে' },
      value: null,
    },
  ],
};
const ITEMS: Readonly<Record<string, DriveListItem>> = {
  open: driveItem(),
  notEligible: driveItem('kp_cons_2024', { eligibility: NOT_ELIGIBLE, canStart: false }),
  upcoming: driveItem('wbp_si_2024', {
    window: 'upcoming',
    canStart: false,
    fee: null,
    categoryLabel: null,
  }),
  incomplete: driveItem('wbp_cons_2024', {
    eligibility: {
      overall: 'profile_incomplete',
      missingSections: ['address', 'education', 'languages'],
      rules: [],
    },
    fee: null,
    canStart: false,
  }),
};

function drives(...names: readonly string[]) {
  return (lang: Lang): ReactElement =>
    createElement(DrivesScreen, {
      lang,
      // As in the answer of the API: no category for a profile that is not complete.
      drives: names
        .flatMap((name) => ITEMS[name] ?? [])
        .map((item) =>
          item.eligibility.overall === 'profile_incomplete'
            ? { ...item, categoryLabel: null }
            : item,
        ),
    });
}

// ---------- The application ----------

const VALUES = {
  birth_date: '1995-06-15',
  gender: 'M',
  category: 'G',
  domicile_state: '36',
  ews: false,
  service_group: 'H',
  service_years: 3,
  service_months: 0,
  service_days: 0,
  nco: false,
  msp: false,
  class_x_year: 2011,
  hs_passed: true,
  hs_year: 2013,
};
const PDF = {
  contentTypes: ['application/pdf'],
  minBytes: 102400,
  maxBytes: 307200,
  widthPx: null,
  heightPx: null,
};
const DOCUMENTS: readonly DraftDocument[] = [
  {
    slot: 'document.madhyamik_admit',
    label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
    needed: true,
    requiredIf: null,
    limits: PDF,
  },
  {
    slot: 'document.caste_cert',
    label: { en: 'Caste certificate', bn: 'জাতি শংসাপত্র' },
    needed: true,
    requiredIf: { op: 'in', field: 'category', values: ['C', 'T', 'O'] },
    limits: { ...PDF, contentTypes: ['application/pdf', 'image/jpeg'] },
  },
  {
    slot: 'document.msp_cert',
    label: { en: 'MSP certificate', bn: 'এমএসপি শংসাপত্র' },
    needed: false,
    requiredIf: { op: 'is_true', field: 'msp' },
    limits: PDF,
  },
];

function checked<T extends DraftFile>(file: T): T {
  const contentType = file.slot.startsWith('document.') ? 'application/pdf' : 'image/jpeg';
  return {
    ...file,
    state: 'checked',
    sizeBytes: 20480,
    contentType,
    checkedAt: '2024-03-10T06:00:00.000Z',
  };
}

/** A draft with 3 documents. `done` has the slots with a checked file. */
function withDocuments(done: readonly string[], changes: Partial<DraftView> = {}): DraftView {
  const view = draftView('wbp_cons_2024');
  const files: DraftFile[] = [
    ...view.files,
    ...DOCUMENTS.map((document) => ({
      slot: document.slot,
      label: document.label,
      required: true as const,
      state: 'missing' as const,
      sizeBytes: null,
      contentType: null,
      checkedAt: null,
      limits: document.limits,
    })),
  ];
  return {
    ...view,
    values: { ...VALUES },
    documents: [...DOCUMENTS],
    files: files.map((file) => (done.includes(file.slot) ? checked(file) : file)),
    ...changes,
  };
}

/** A draft with each step complete. */
function complete(changes: Partial<DraftView> = {}): DraftView {
  const view = draftView('wbp_cons_2024');
  const shown = ['service_years', 'service_months', 'service_days', 'hs_year'];
  return {
    ...view,
    values: { ...VALUES },
    visibleFields: view.form.fields
      .filter((field) => field.showIf === undefined || shown.includes(field.id))
      .map((field) => field.id),
    sections: view.sections.map((section) => ({ id: section.id, state: 'complete' as const })),
    files: view.files.map(checked),
    declarations: declaredBoth(),
    savedAt: '2024-03-10T06:00:00.000Z',
    ...changes,
  };
}

const SUBMITTED: Partial<DraftView> = {
  state: 'submitted',
  applicationNo: 'WC24000001',
  submittedAt: '2024-03-10T06:30:00.000Z',
  place: 'Kolkata',
};

function apply(view: DraftView, sectionParam?: string) {
  return (lang: Lang): ReactElement => createElement(ApplyScreen, { lang, view, sectionParam });
}

// ---------- My applications ----------

const ENTRY: ApplicationListItem = {
  driveCode: 'wbp_cons_2024',
  names: {
    en: 'WBP Constable / Lady Constable 2024',
    bn: 'পশ্চিমবঙ্গ পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪',
  },
  applicationNo: 'WC000001',
  state: 'submitted',
  paymentState: 'not_required',
  changedAt: '2024-03-10T06:30:00.000Z',
  nextAction: { kind: 'download', href: '/candidate/v1/drives/wbp_cons_2024/application/pdf' },
};
const ENTRIES: readonly ApplicationListItem[] = [
  ENTRY,
  {
    ...ENTRY,
    driveCode: 'kp_cons_2024',
    applicationNo: 'KC000007',
    paymentState: 'pending',
    nextAction: { kind: 'pay', inactive: true },
  },
  {
    ...ENTRY,
    driveCode: 'wbp_si_2024',
    applicationNo: null,
    state: 'draft',
    paymentState: null,
    nextAction: { kind: 'none' },
  },
  { ...ENTRY, driveCode: 'kp_si_2023', state: 'held', nextAction: { kind: 'none' } },
  { ...ENTRY, driveCode: 'kp_si_2023', state: 'cancelled', nextAction: { kind: 'none' } },
];

/** The 7 pages of package C, each with its states. The name is the name of the file. */
const PAGES: Readonly<Record<string, readonly PageState[]>> = {
  profile: [
    { name: 'read, complete', element: profile(PROFILE) },
    { name: 'read, saved', element: profile(PROFILE, { savedKey: 'profile.saved.address' }) },
    { name: 'read, new account', element: profile(NEW_PROFILE) },
    { name: 'read, 2 pending sections', element: profile(PENDING_PROFILE) },
    { name: 'edit personal', element: profile(PROFILE, { edit: 'personal' }) },
    {
      name: 'edit personal, sent empty',
      element: profile(NEW_PROFILE, { edit: 'personal' }),
      send: true,
    },
    { name: 'edit address', element: profile(PROFILE, { edit: 'address' }) },
    { name: 'edit education', element: profile(PROFILE, { edit: 'education' }) },
    { name: 'edit languages', element: profile(PROFILE, { edit: 'languages' }) },
    { name: 'edit aadhaar', element: profile(PROFILE, { edit: 'aadhaar' }) },
    {
      name: 'remove aadhaar',
      element: profile(PROFILE, { edit: 'aadhaar', removeAadhaar: true }),
    },
  ],
  advertisements: [
    { name: 'open, not eligible, upcoming', element: drives('open', 'notEligible', 'upcoming') },
    { name: 'profile not complete', element: drives('incomplete') },
    { name: 'no drive', element: drives() },
  ],
  application: [
    {
      name: 'start',
      element: (lang) => createElement(StartPanel, { lang, item: ITEMS['open'] }),
    },
    {
      name: 'start, not eligible',
      element: (lang) => createElement(StartPanel, { lang, item: ITEMS['notEligible'] }),
    },
    {
      name: 'start, upcoming',
      element: (lang) => createElement(StartPanel, { lang, item: ITEMS['upcoming'] }),
    },
    {
      name: 'profile needed',
      element: (lang) =>
        createElement(ProfileNeededPanel, {
          lang,
          item: ITEMS['incomplete'],
          missingSections: ['address', 'education'],
        }),
    },
    { name: 'not available', element: (lang) => createElement(UnavailablePanel, { lang }) },
    { name: 'step 1', element: apply(draftView()) },
    { name: 'step 2', element: apply(draftView(), 'service') },
    { name: 'step 2, sent empty', element: apply(draftView(), 'service'), send: true },
    { name: 'step 3 of a complete draft', element: apply(complete(), 'education') },
    { name: 'step 1 of 5 sections', element: apply(draftView('wbp_si_2024')) },
    { name: 'closed', element: apply(complete({ window: 'closed' })) },
  ],
  documents: [
    { name: 'each file missing', element: apply(withDocuments([]), 'uploads') },
    { name: 'sent empty', element: apply(withDocuments([]), 'uploads'), send: true },
    {
      name: '3 files uploaded',
      element: apply(
        withDocuments(['photo', 'signature', 'document.madhyamik_admit'], {
          declarations: declaredBoth(),
        }),
        'uploads',
      ),
    },
  ],
  preview: [
    { name: 'complete', element: apply(complete(), 'preview') },
    { name: 'sent empty', element: apply(complete(), 'preview'), send: true },
  ],
  submitted: [
    { name: 'fee due', element: apply(complete(SUBMITTED)) },
    { name: 'no fee', element: apply(complete({ ...SUBMITTED, paymentState: 'not_required' })) },
  ],
  applications: [
    {
      name: '5 applications',
      element: (lang) => createElement(ApplicationsScreen, { lang, applications: ENTRIES }),
    },
    {
      name: 'no application',
      element: (lang) => createElement(ApplicationsScreen, { lang, applications: [] }),
    },
  ],
};

/**
 * The additions that the plan names: 1 new entry of a page, directly after an entry of before. All
 * other entries are the entries of the fixed list. Task C1: the count of the complete sections in the
 * head of the profile page (the sample; the summary strip has it only as the name of the bar).
 */
const ADDED: Readonly<
  Record<string, readonly { after: MessageKey; oneOf: (lang: Lang) => readonly string[] }[]>
> = {
  profile: [
    {
      after: 'profile.intro',
      oneOf: (lang) =>
        [0, 1, 2, 3, 4, 5].map((n) =>
          t(lang, 'profile.sectionsComplete', { n: formatNumber(n, lang) }),
        ),
    },
  ],
};

/** The list with no permitted addition. An addition that is not at its place fails. */
function withoutAdded(page: string, lang: Lang, list: readonly string[]): string[] {
  const out = [...list];
  for (const { after, oneOf } of ADDED[page] ?? []) {
    const index = out.indexOf(`text ${t(lang, after)}`) + 1;
    expect(index, `${lang} ${after}`).toBeGreaterThan(0);
    const permitted = oneOf(lang).map((text) => `text ${text}`);
    expect(permitted, `${lang} addition after ${after}`).toContain(out[index]);
    out.splice(index, 1);
  }
  if (page === 'advertisements') withoutCategory(lang, out);
  if (page === 'advertisements') withoutSeeLinks(lang, out);
  if (page === 'profile') withoutPreviewLink(lang, out);
  if (page === 'profile') withoutObcCommunity(lang, out);
  if (page === 'profile') withoutChangeNotice(lang, out);
  if (page === 'submitted') withoutDetailsDate(lang, out);
  if (page === 'documents') withoutPasswordRule(lang, out);
  withoutPictures(lang, out);
  return out;
}

/** R1-174: each row with a file chooser for a PDF shows the rule of the password, after the limits of the file. */
function withoutPasswordRule(lang: Lang, out: string[]): void {
  const rule = `text , ${t(lang, 'upload.rules.noPassword')}`;
  expect(out.filter((entry) => entry === rule)).toHaveLength(
    DOCUMENTS.filter((document) => document.needed).length,
  );
  out.splice(0, out.length, ...out.filter((entry) => entry !== rule));
}

/** R1-153: each uploaded document has a picture that opens the larger view: not a text of the page. */
function withoutPictures(lang: Lang, out: string[]): void {
  const [before = '', after = ''] = t(lang, 'upload.preview.open', { title: '\n' }).split('\n');
  for (let index = out.length - 1; index >= 0; index -= 1) {
    const text = /^name (.*)$/.exec(out[index] ?? '')?.[1];
    if (text?.startsWith(before) !== true || !text.endsWith(after)) continue;
    const button = [index - 1, index + 1].find((at) => out[at]?.trim() === 'button button');
    expect(button, 'the button of the picture').toBeDefined();
    out.splice(Math.min(index, button ?? index), 2);
  }
}

/** R1-152: the page has 1 link to the preview of the full profile. */
function withoutPreviewLink(lang: Lang, out: string[]): void {
  const link = `link ${languageHref('/profile/preview', lang)} ${t(lang, 'profile.preview.open')}`;
  expect(out.filter((entry) => entry === link)).toHaveLength(1);
  out.splice(out.indexOf(link), 1);
}

/** R1-150: each advertisement has the link to its page, 1 time, after its texts. No drive has a guide. */
function withoutSeeLinks(lang: Lang, out: string[]): void {
  const isSee = (entry: string): boolean =>
    entry.startsWith('link ') && entry.includes(` ${t(lang, 'home.open.see')}: `);
  const names = out
    .filter((entry) => entry.startsWith('h2 ') && entry !== `h2 ${t(lang, 'drives.empty')}`)
    .map((entry) => entry.slice(3));
  const seen = out.filter(isSee).map((entry) => entry.slice(entry.indexOf(': ') + 2));
  expect(seen, `${lang} the links to the advertisements`).toEqual(names);
  out.splice(0, out.length, ...out.filter((entry) => !isSee(entry)));
}

/**
 * R1-147 (owner decision of 2026-12-29, message 1): each form has 1 text on the applications, directly
 * before its submit button. The candidate of these states has no application.
 */
function withoutChangeNotice(lang: Lang, out: string[]): void {
  const permitted = (['profile.change.new', 'profile.change.aadhaar'] as const).map(
    (key) => `text ${t(lang, key)}`,
  );
  const submit = out.findIndex((entry) => entry.startsWith('button submit '));
  const at = out.findIndex((entry) => permitted.includes(entry));
  expect(at, `${lang} the text on the applications`).toBe(submit === -1 ? -1 : submit - 1);
  if (at !== -1) out.splice(at, 1);
}

/** R1-147 (message 3): the date of the details is on the page of a submitted application, 1 time. */
function withoutDetailsDate(lang: Lang, out: string[]): void {
  const date = formatDate('2024-03-10T06:30:00.000Z', lang);
  const at = out.indexOf(`text ${t(lang, 'submitted.asOn', { date })}`);
  expect(at, `${lang} the date of the details`).toBeGreaterThan(0);
  out.splice(at, 1);
}

/** R1-142 (owner decision of 2026-12-28): the OBC community is directly after the category OBC. */
function withoutObcCommunity(lang: Lang, out: string[]): void {
  const at = out.indexOf(`text ${t(lang, 'profile.field.obcCommunity')}`);
  if (at === -1) return;
  expect(out[at - 1], `${lang} the entry before`).toBe(`text ${t(lang, 'profile.category.OBC')}`);
  expect(out[at + 1], `${lang} the community`).toBe('text Kurmi');
  out.splice(at, 2);
}

/**
 * Task C2: the category of the candidate is directly after the fee for this category, in each drive
 * that has a category for the profile (`categoryLabel`). The colon of the label is its own text (only
 * for a screen reader).
 */
function withoutCategory(lang: Lang, out: string[]): void {
  const label = `text ${t(lang, 'frame.category')}`;
  for (let at = out.indexOf(label); at !== -1; at = out.indexOf(label)) {
    expect(out[at - 1], `${lang} the entry before the category`).toMatch(/^text .*₹[0-9০-৯]+$/);
    expect(out[at + 1], `${lang} colon`).toBe('text :');
    expect(out[at + 2], `${lang} category`).toBe(`text ${lang === 'en' ? 'General' : 'সাধারণ'}`);
    out.splice(at, 3);
  }
}

/**
 * R1-121 (owner answers Q2 and Q3): the count of the complete sections shows 1 time, in the page
 * head, so the recorded strip loses its text (the name of the progress bar keeps it); and the page of
 * a drive that is not open has a link to the advertisements after its text.
 */
function withR1121(page: string, lang: Lang, name: string, list: readonly string[]): string[] {
  const out = [...list];
  if (page === 'profile') {
    const bar = out.findIndex((entry) => entry.startsWith('progress '));
    const count = (out[bar - 1] ?? '').replace(/^name /, 'text ');
    const at = out.indexOf(count);
    expect(at, `${lang} ${name} count of the strip`).toBeGreaterThan(0);
    expect(out[at - 1], `${lang} ${name}`).toBe(`text ${t(lang, 'profile.emailVerified')}`);
    out.splice(at, 1);
  }
  if (page === 'application' && name === 'start, upcoming') {
    const at = out.indexOf(`text ${t(lang, 'apply.notOpen')}`);
    expect(at, `${lang} ${name}`).toBe(out.length - 1);
    const href = lang === 'en' ? '/drives' : '/bn/drives';
    out.push(`link ${href} ${t(lang, 'applications.empty.action')}`);
  }
  return out;
}

/**
 * R1-104 (owner answer Q4 of 2026-12-25): the hint of the name has the admit card and not the
 * certificate. The recorded list keeps the old text.
 */
function withAdmitCard(page: string, lang: Lang, name: string, list: readonly string[]): string[] {
  const old = { en: 'As in your Madhyamik certificate', bn: 'মাধ্যমিক শংসাপত্রে যেমন আছে' }[lang];
  // The 2 Aadhaar states do not show the name.
  const has = page === 'profile' && !name.endsWith('aadhaar');
  expect(list.join('\n').includes(old), `${lang} ${name}`).toBe(has);
  return list.map((entry) => entry.replace(old, t(lang, 'profile.hint.name')));
}

/**
 * The screen check of package C: with no open drive, the page does not say "These advertisements are
 * open now". The recorded list keeps the text; it must be there 1 time in this state only.
 */
function withoutUntrue(
  page: string,
  lang: Lang,
  name: string,
  list: readonly string[],
): readonly string[] {
  if (page !== 'advertisements' || name !== 'no drive') return list;
  const out = list.filter((entry) => entry !== `text ${t(lang, 'drives.intro')}`);
  expect(out, `${lang} ${name}`).toHaveLength(list.length - 1);
  return out;
}

/**
 * R1-141 (owner decisions of 2026-12-28): the profile and the preview do not have the community; in
 * the forms the hint of a read-only value is after the value; R1-153: marks and
 * grade have "(optional)" again, as in the recorded list.
 */
function withR1141(page: string, lang: Lang, name: string, list: readonly string[]): string[] {
  const out = [...list];
  if (page !== 'profile' && page !== 'preview') return out;
  const text = (key: MessageKey): string => `text ${t(lang, key)}`;
  // The row of the community, or its label, its mark and its select.
  const row = out.indexOf(text('profile.field.community'));
  if (row === -1) {
    expect(page, `${lang} ${name} community`).toBe('profile');
  } else if (out[row + 1] === text('profile.notGiven')) {
    out.splice(row, 2);
  } else {
    expect(out[row + 1], `${lang} ${name}`).toBe(text('field.optional'));
    expect(out[row + 2], `${lang} ${name}`).toMatch(/^field select name=community /);
    out.splice(row, 3);
  }
  const hints = (
    ['profile.hint.name', 'profile.hint.stateLocked', 'profile.hint.categoryOtherState'] as const
  ).map(text);
  const labels = (
    [
      'profile.field.name',
      'profile.field.permanentState',
      'profile.field.state',
      'frame.category',
    ] as const
  ).map(text);
  for (let at = 1; at < out.length - 1; at += 1) {
    const [label = '', hint = '', value = ''] = out.slice(at - 1, at + 2);
    if (hints.includes(hint) && labels.includes(label)) out.splice(at, 2, value, hint);
  }
  return out;
}

/**
 * R1-153 (owner decision): the education needs no marks and no grade. So this section is complete and
 * has no notice. The recorded list keeps the old notice and the old count.
 */
function withR1153(lang: Lang, name: string, list: readonly string[]): string[] {
  if (name !== 'read, 2 pending sections') return [...list];
  const section = t(lang, 'profile.section.education');
  const count = (n: number): string =>
    t(lang, 'profile.sectionsComplete', { n: formatNumber(n, lang) });
  // The link directly after the notice, and not the "Edit" link of the section.
  const notice = 1 + list.indexOf(`text ${R1_153_REMOVED['profile.pending.education'][lang]}`);
  expect(list[notice], lang).toMatch(/^link \?edit=education#education /);
  return list
    .filter((_, index) => index !== notice && index !== notice - 1)
    .map((entry) =>
      entry === `link #education ${section}`
        ? `${entry} (${t(lang, 'profile.complete')})`
        : entry.replace(count(3), count(4)).replace(/^progress 3 /, 'progress 4 '),
    );
}

/**
 * R1-151 (a request of the Board): the card of an open drive with no known fee (the profile is not
 * complete) has the last date with no "pay". The recorded list keeps the old text.
 */
function withR1151(page: string, lang: Lang, name: string, list: readonly string[]): string[] {
  const label = (key: 'drives.lastDate' | 'drives.lastDateNoFee'): string =>
    t(lang, key).split('{date}')[0] ?? '';
  if (page !== 'advertisements' || name !== 'profile not complete') return [...list];
  const old = `text ${label('drives.lastDate')}`;
  expect(list.filter((entry) => entry.startsWith(old))).toHaveLength(1);
  return list.map((entry) => entry.replace(old, `text ${label('drives.lastDateNoFee')}`));
}

/** R1-157 (owner decision): the limits of an answer show before it. The recorded list has none of them. */
function withoutLimits(lang: Lang, list: readonly string[]): string[] {
  const rules = (
    ['profile.rules.names', 'profile.rules.address', 'profile.rules.education'] as const
  ).map((key) => `text ${t(lang, key)}`);
  const limit =
    lang === 'en'
      ? /^text (From \d+ to \d+\.|\d+ characters or fewer\.)$/
      : /^text ([০-৯]+ থেকে [০-৯]+-এর মধ্যে।|সর্বাধিক [০-৯]+টি অক্ষর।)$/;
  return list.filter((entry) => !rules.includes(entry) && !limit.test(entry));
}

type Lists = Record<string, Record<string, string[]>>;

async function listOf(state: PageState, lang: Lang): Promise<string[]> {
  const { container } = render(state.element(lang));
  const settle = () =>
    act(async () => {
      for (let i = 0; i < 12; i += 1) await Promise.resolve();
    });
  await settle();
  if (state.send === true) {
    const form = container.querySelector('form');
    if (form === null) throw new Error(`no form: ${state.name}`);
    fireEvent.submit(form);
    await settle();
  }
  const list = contentListOf(container);
  cleanup();
  return list;
}

/** The files that hold a limit, a rule or a check of a field, and the files of the drives. */
function ruleFiles(): string[] {
  const sources = (folder: string, only?: readonly string[]): string[] =>
    readdirSync(join(ROOT, folder))
      .filter((name) => (only === undefined ? name.endsWith('.ts') : only.includes(name)))
      .map((name) => `${folder}/${name}`);
  const drive = (code: string): string[] =>
    readdirSync(join(ROOT, 'drives', code)).map((name) => `drives/${code}/${name}`);
  return [
    ...['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'].flatMap(drive),
    'drives/open-points.json',
    ...sources('packages/rules/src'),
    ...sources('packages/profile/src/rules'),
    ...sources('packages/application/src', [
      'check.ts',
      'checklist.ts',
      'declaration.ts',
      'declarations.ts',
      'form-rules.ts',
      'number.ts',
      'place.ts',
      'uploads.ts',
    ]),
  ].sort();
}

function sha256(file: string): string {
  const text = readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n');
  return createHash('sha256').update(text).digest('hex');
}

function baseline<T>(name: string, now: T): T {
  const file = join(FOLDER, `${name}.json`);
  if (RECORD) writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`);
  return JSON.parse(readFileSync(file, 'utf8')) as T;
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.reject(new Error('no fetch in this test'))),
  );
  vi.mocked(client.loadFileLink).mockResolvedValue('http://127.0.0.1:9000/b/preview.jpg');
  vi.mocked(client.loadMasters).mockImplementation((path: string) =>
    Promise.resolve(
      path === 'states'
        ? [
            { code: '36', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ' },
            { code: '10', nameEn: 'Bihar', nameBn: 'বিহার' },
          ]
        : [{ code: 'D01', nameEn: 'Nadia', nameBn: 'নদিয়া' }],
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('the content of the inner pages', () => {
  for (const [page, states] of Object.entries(PAGES)) {
    it(`TC-R1-97-59 the content list of the page does not change: ${page}`, async () => {
      const now: Lists = {};
      for (const lang of LANGS) {
        const lists: Record<string, string[]> = {};
        for (const state of states) lists[state.name] = await listOf(state, lang);
        now[lang] = lists;
      }
      const before = baseline(page, now);
      for (const lang of LANGS) {
        expect(Object.keys(before[lang] ?? {})).toEqual(states.map((state) => state.name));
        for (const { name } of states) {
          const list = now[lang]?.[name] ?? [];
          expect(list.length, `${lang} ${name}`).toBeGreaterThan(0);
          expect(
            comparable(withoutAdded(page, lang, withoutLimits(lang, list))),
            `${lang} ${name}`,
          ).toEqual(
            comparable(
              withR1153(
                lang,
                name,
                withR1141(
                  page,
                  lang,
                  name,
                  withR1121(
                    page,
                    lang,
                    name,
                    withAdmitCard(
                      page,
                      lang,
                      name,
                      withoutUntrue(
                        page,
                        lang,
                        name,
                        withR1151(page, lang, name, before[lang]?.[name] ?? []),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        }
      }
    });
  }

  it('TC-R1-97-59 the rules, the limits and the files of the drives do not change', () => {
    const files = ruleFiles();
    const now = Object.fromEntries(files.map((file) => [file, sha256(file)]));
    expect(files.length).toBeGreaterThan(30);
    expect(now).toEqual(baseline('rule-files', now));
  });
});
