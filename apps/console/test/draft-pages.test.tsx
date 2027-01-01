// The pages of the configuration drafts (R1-108), with the answers of the admin group replaced.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { MeView, VersionView } from '../lib/admin-api.server.js';
import type { CheckError, DraftCheckView, DraftView } from '../lib/draft-view.js';
import { draftTokenOf } from '../lib/form-token.server.js';
import {
  seatFormErrors,
  seatFormOf,
  seatInputOf,
  type DraftMatrixView,
  type DraftSeatMatrix,
} from '../lib/seat-form.js';
import { encodeStaff } from '../lib/staff-context.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  getVersion: vi.fn(),
  getDrafts: vi.fn(),
  getDraft: vi.fn(),
  getDraftCheck: vi.fn(),
  getDraftMatrix: vi.fn(),
}));

const requestHeaders = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve({ get: (name: string) => requestHeaders.get(name) ?? null }),
  cookies: () => Promise.resolve({ get: (name: string) => ({ name, value: 'A'.repeat(43) }) }),
}));
vi.mock('next/navigation', () => ({
  redirect: () => {
    throw new Error('redirect');
  },
  forbidden: () => {
    throw new Error('forbidden');
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

const { getDraft, getDraftCheck, getDraftMatrix, getDrafts, getVersion } =
  await import('../lib/admin-api.server.js');
const listPage = await import('../app/drives/config-drafts/page.js');
const startPage = await import('../app/drives/config-drafts/new/page.js');
const draftPage = await import('../app/drives/config-drafts/[id]/page.js');
const discardPage = await import('../app/drives/config-drafts/[id]/discard/page.js');
const matrixPage = await import('../app/drives/config-drafts/[id]/seat-matrix/page.js');
const seatListPage = await import('../app/seat-matrix/page.js');
const otherPartsPage = await import('../app/drives/config-drafts/[id]/other-parts/page.js');

const SESSION = 'A'.repeat(43);
const ID = '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const SOURCE = { drive: 'kp_cons_2024', version: '1' };
const TECHNICAL =
  'A technical person must change the rules, the form fields, the documents and the declarations until the full editor (R1-30) is built.';

function me(id: string, role: string): MeView {
  return {
    id,
    email: `${id}@prb.example.test`,
    name: id,
    role,
    passwordMustChange: false,
    permissions: [],
  };
}
const SA1 = me('sa1', 'super_admin');
const PA1 = me('pa1', 'prb_admin');

const VERSION: VersionView = {
  driveCode: 'kp_cons_2024',
  names: { en: 'KP Constable / Lady Constable 2024', bn: 'কলকাতা পুলিশ' },
  publishedVersion: 1,
  version: 1,
  state: 'published',
  contentHash: 'a'.repeat(64),
  recordedAt: '2026-12-08T09:00:00.000Z',
  preparedBy: null,
  preparedAt: null,
  decidedBy: null,
  decidedAt: null,
  refusalReason: null,
  publishedBy: null,
  publishedAt: null,
  liveAt: null,
  withdrawnBy: null,
  withdrawnAt: null,
  withdrawalReason: null,
  testCandidates: { status: 'passed', total: 1, passed: 1, failed: 0, results: [] },
  recheck: null,
  recheckRun: null,
  decision: null,
  origin: null,
  labels: { fields: {}, documents: {} },
  seatMatrix: null,
};
const MISSING: VersionView = {
  ...VERSION,
  testCandidates: { status: 'missing', total: 0, passed: 0, failed: 0, results: [] },
};

const DRAFT: DraftView = {
  id: ID,
  driveCode: 'kp_cons_2027',
  version: 1,
  state: 'open',
  revision: 1,
  names: { en: 'KP <b>Constable</b>', bn: 'কলকাতা পুলিশ' },
  source: { driveCode: 'kp_cons_2024', version: 1 },
  createdBy: { id: 'sa1', name: 'RINA DAS' },
  createdAt: '2026-12-08T09:00:00.000Z',
  updatedBy: { id: 'sa2', name: 'TAPAS GHOSH' },
  updatedAt: '2026-12-08T09:10:00.000Z',
  writers: [],
  basic: {
    names: { en: 'KP <b>Constable</b>', bn: 'কলকাতা পুলিশ' },
    advertisementNo: 'KPCONS2024',
    opensAt: '2024-03-01T00:00:01+05:30',
    closesAt: '2024-03-29T23:59:59+05:30',
    ageReferenceDate: '2024-01-01',
    editWindow: {
      opensAt: '2024-04-01T00:00:00+05:30',
      closesAt: '2024-04-07T23:59:59+05:30',
      maxEdits: 1,
      fieldCount: 0,
    },
    posts: [{ code: 'si', nameEn: 'Sub-Inspector', nameBn: 'সাব-ইন্সপেক্টর', total: 1200 }],
    seatMatrixPosts: null,
    esahaj: { enabled: true, chargePaise: 2300 },
    feeRows: [{ id: 'fee_full', applicationFee: 15000, processingCharge: 2050, hasRule: false }],
  },
  otherParts: {
    ageBands: [{ id: 'g_mf', minYears: 18, maxYears: null, hasCondition: true }],
    eligibilityRules: [{ id: 'education', hasCondition: false }],
    sections: [{ id: 'personal', title: { en: 'Personal details', bn: 'ব্যক্তিগত তথ্য' } }],
    fields: [
      {
        id: 'gender',
        section: 'personal',
        type: 'pick_list',
        required: true,
        label: { en: 'Gender', bn: 'লিঙ্গ' },
      },
    ],
    documents: [],
    declarations: [{ id: 'true_info', en: 'The data is true', bn: 'তথ্য সত্য' }],
    seatMatrix: null,
    seatMatrixState: 'none',
  },
  warnings: [],
  request: null,
  database: 'none',
  newerVersion: null,
};

type Query = Record<string, string | string[] | undefined>;
const signedIn = (staff: MeView): void => {
  requestHeaders.set('x-prb-staff', encodeStaff(staff));
};
const start = async (query: Query): Promise<string> =>
  renderToStaticMarkup(await startPage.default({ searchParams: Promise.resolve(query) }));
const startTitle = async (query: Query): Promise<unknown> =>
  (await startPage.generateMetadata({ searchParams: Promise.resolve(query) })).title;
const pageOf = (id: string, query: Query = {}) => ({
  params: Promise.resolve({ id }),
  searchParams: Promise.resolve(query),
});
const draftHtml = async (query: Query = {}): Promise<string> =>
  renderToStaticMarkup(await draftPage.default(pageOf(ID, query)));
const otherHtml = async (): Promise<string> =>
  renderToStaticMarkup(await otherPartsPage.default(pageOf(ID)));
const show = (draft: DraftView): void => {
  vi.mocked(getDraft).mockResolvedValue({ status: 'ok', value: draft });
};

// The label and the text of each row of the lists of the page.
function detailsOf(html: string): Record<string, string> {
  return Object.fromEntries(
    Array.from(html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g), (match) => [
      match[1] ?? '',
      (match[2] ?? '').replace(/<[^>]*>/g, ''),
    ]),
  );
}

beforeEach(() => {
  signedIn(SA1);
  vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: VERSION });
  vi.mocked(getDrafts).mockResolvedValue({ status: 'ok', value: { drafts: [DRAFT] } });
  show(DRAFT);
});

afterEach(() => {
  requestHeaders.clear();
  vi.mocked(getVersion).mockReset();
  vi.mocked(getDrafts).mockReset();
  vi.mocked(getDraft).mockReset();
  vi.mocked(getDraftCheck).mockReset();
  vi.mocked(getDraftMatrix).mockReset();
});

describe('the start page of a draft', () => {
  it('TC-R1-108-14 (page) a version with no test candidates has the text and no form', async () => {
    vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: MISSING });
    // The same after a refusal of the admin group.
    for (const query of [SOURCE, { ...SOURCE, error: 'test_candidates_missing' }]) {
      const html = await start(query);
      expect(html).toContain('This version has no test candidates. You cannot copy it.');
      expect(html).not.toMatch(/<(form|input|button)/);
      expect(await startTitle(query)).toBe('Start a draft – WBPRB Admin Console');
    }
  });

  it('TC-R1-108-90 (page) an error of the closed list is beside the drive code field', async () => {
    const html = await start({ ...SOURCE, error: 'day_limit' });
    const sentence = 'You started too many drafts in the last 24 hours. Try again later';
    const error = /<p class="rb-error-msg" id="driveCode-error">(.*?)<\/p>/.exec(html)?.[1] ?? '';
    expect(error).toContain(sentence);
    expect(html).toMatch(/<input[^>]*id="driveCode"[^>]*aria-invalid="true"/);
    expect(html).toContain(`<a href="#driveCode">${sentence}</a>`);
    expect(await startTitle({ ...SOURCE, error: 'day_limit' })).toBe(
      'Error: Start a draft – WBPRB Admin Console',
    );

    for (const value of ['<b>x</b>', 'toString', '', ['day_limit', 'x']]) {
      const plain = await start({ ...SOURCE, error: value });
      expect(plain).not.toContain('rb-error-msg');
      expect(plain).not.toContain('rb-errsum');
      expect(plain).not.toContain('aria-invalid');
      expect(await startTitle({ ...SOURCE, error: value })).toBe(
        'Start a draft – WBPRB Admin Console',
      );
    }
  });

  it('TC-R1-108-47 (page) the form has the source, the token of the start and the source code', async () => {
    const html = await start(SOURCE);
    expect(html).toContain('action="/drives/config-drafts/act"');
    expect(html).toContain('<input type="hidden" name="action" value="start"/>');
    expect(html).toContain('<input type="hidden" name="drive" value="kp_cons_2024"/>');
    expect(html).toContain('<input type="hidden" name="version" value="1"/>');
    expect(html).toContain(`name="token" value="${draftTokenOf(SESSION, null, 'start')}"`);
    expect(html).toMatch(/<input[^>]*name="driveCode"[^>]*value="kp_cons_2024"/);
  });

  it('TC-R1-108-54 (page) no write right: 403; a bad source: 404; no call for the 2', async () => {
    for (const query of [{}, { ...SOURCE, drive: "kp'--" }, { ...SOURCE, version: '0' }]) {
      await expect(start(query)).rejects.toThrow('notFound');
      await expect(startTitle(query)).rejects.toThrow('notFound');
    }
    signedIn(PA1);
    await expect(start(SOURCE)).rejects.toThrow('forbidden');
    await expect(start({})).rejects.toThrow('forbidden');
    await startTitle(SOURCE);
    expect(getVersion).not.toHaveBeenCalled();
  });
});

describe('the list of the drafts', () => {
  const listHtml = async (query: Query = {}): Promise<string> =>
    renderToStaticMarkup(await listPage.default({ searchParams: Promise.resolve(query) }));

  it('TC-R1-108-54 (list) each reader sees the drafts, only a writer sees how to start one', async () => {
    const help = 'select &quot;Make a draft from this version&quot;';
    const own = await listHtml();
    expect(own).toContain(`<a href="/drives/config-drafts/${ID}">kp_cons_2027</a>`);
    expect(own).toContain('KP &lt;b&gt;Constable&lt;/b&gt;');
    expect(own).toContain('<span lang="bn">কলকাতা পুলিশ</span>');
    expect(own).toContain('kp_cons_2024 version 1');
    expect(own).toContain('TAPAS GHOSH');
    expect(own).toContain('8 December 2026, 2:40:00 pm IST');
    expect(own).toContain(help);
    // The act route sends a discard to the list.
    expect(await listHtml({ notice: 'discarded' })).toContain('The draft is discarded.');

    signedIn(PA1);
    expect(await listHtml()).toContain('kp_cons_2027');
    expect(await listHtml()).not.toContain(help);
    vi.mocked(getDrafts).mockResolvedValue({ status: 'ok', value: { drafts: [] } });
    expect(await listHtml()).toContain('No open drafts');
    expect(await listHtml()).not.toContain('<table');
  });
});

describe('the page of a draft', () => {
  it('TC-R1-108-54 (read only) the basic data as text, with no control', async () => {
    signedIn(PA1);
    const html = await draftHtml();
    expect(html).not.toMatch(/<(form|input|select|textarea|button)/);
    expect(html).toContain(TECHNICAL);
    expect(html).toContain(`href="/drives/config-drafts/${ID}/other-parts"`);
    expect(detailsOf(html)).toMatchObject({
      'Drive code': 'kp_cons_2027',
      Version: '1',
      Source: 'kp_cons_2024 version 1',
      State: 'Open',
      'Last writer': 'TAPAS GHOSH',
      'Last change': '8 December 2026, 2:40:00 pm IST',
      'English name': 'KP &lt;b&gt;Constable&lt;/b&gt;',
      'Advertisement number': 'KPCONS2024',
      'Opening time (IST)': '1 March 2024, 12:00:01 am IST',
      'Closing time (IST)': '29 March 2024, 11:59:59 pm IST',
      'Age reference date': '1 January 2024',
      'Edit window': 'Yes',
      'Number of edits': '1',
      'Post 1: code': 'si',
      'Post 1: total': '1,200',
      'e-Sahaj channel': 'Yes',
      'e-Sahaj charge': '₹23',
      'Fee row 1: ID': 'fee_full',
      'Fee row 1: application fee': '₹150',
      'Fee row 1: processing charge': '₹20.50',
    });
  });

  it('TC-R1-108-25 (page) a value that the check refuses shows as it is stored', async () => {
    signedIn(PA1);
    show({
      ...DRAFT,
      updatedBy: { id: 'x', name: '' },
      basic: {
        ...DRAFT.basic,
        advertisementNo: '',
        opensAt: 'soon',
        closesAt: '2024-02-31T23:59:59+05:30',
        ageReferenceDate: '2024-02-31',
        editWindow: null,
        posts: [{ code: '', nameEn: '', nameBn: '', total: -1 }],
        esahaj: { enabled: false, chargePaise: null },
        feeRows: [{ id: 'f', applicationFee: 0.5, processingCharge: -100, hasRule: false }],
      },
    });
    const details = detailsOf(await draftHtml());
    expect(details).toMatchObject({
      'Last writer': 'Unknown',
      'Advertisement number': 'Not set',
      'Opening time (IST)': 'soon',
      'Closing time (IST)': '2024-02-31T23:59:59+05:30',
      'Age reference date': '2024-02-31',
      'Edit window': 'No',
      'Post 1: code': 'Not set',
      'Post 1: total': '-1',
      'e-Sahaj charge': 'Not set',
      'Fee row 1: application fee': '0.005',
      'Fee row 1: processing charge': '-1',
    });
    expect(details).not.toHaveProperty('Number of edits');
    show({ ...DRAFT, basic: { ...DRAFT.basic, posts: [] } });
    expect(await draftHtml()).toContain('This configuration has no posts.');
  });

  it('TC-R1-108-47 (notice) a notice of the closed list, and the state of a closed draft', async () => {
    expect(await draftHtml({ notice: 'started' })).toContain('The draft is started.');
    expect(await draftHtml({ notice: '<b>x</b>' })).not.toContain('role="status"');
    show({ ...DRAFT, state: 'discarded' });
    const html = await draftHtml({ notice: 'closed' });
    expect(html).toContain('This draft is not open. Nothing changed.');
    // Who discarded it and when.
    expect(detailsOf(html)).toMatchObject({
      State: 'Discarded',
      'Discarded by': 'TAPAS GHOSH',
      'Discarded on': '8 December 2026, 2:40:00 pm IST',
    });
    expect(detailsOf(html)).not.toHaveProperty('Last writer');
  });

  it('TC-R1-108-55 (page) an ID that is not a UUID gives 404 with no call', async () => {
    for (const page of [draftPage, otherPartsPage]) {
      await expect(page.default(pageOf('new'))).rejects.toThrow('notFound');
      await expect(page.generateMetadata(pageOf('new'))).rejects.toThrow('notFound');
    }
    expect(getDraft).not.toHaveBeenCalled();
    vi.mocked(getDraft).mockResolvedValue({ status: 'not_found' });
    for (const page of [draftPage, otherPartsPage]) {
      await expect(page.default(pageOf(ID))).rejects.toThrow('notFound');
      await expect(page.generateMetadata(pageOf(ID))).rejects.toThrow('notFound');
    }
  });
});

const PASSED: DraftCheckView = {
  id: ID,
  revision: 1,
  status: 'passed',
  contentHash: 'b'.repeat(64),
  errors: [],
  candidates: { total: 195, passed: 195, failed: 0, gaps: 0 },
  warnings: [],
};
const checked = (change: Partial<DraftCheckView>): void => {
  vi.mocked(getDraftCheck).mockResolvedValue({ status: 'ok', value: { ...PASSED, ...change } });
};
const configError = (
  path: string,
  code: string,
  params: CheckError['params'] = {},
): CheckError => ({
  source: 'config',
  path,
  code,
  params,
});
const invalid = (...errors: CheckError[]): Partial<DraftCheckView> => ({
  status: 'invalid_config',
  contentHash: null,
  errors,
  candidates: { total: 0, passed: 0, failed: 0, gaps: 0 },
});
const CHECK = { check: '1' };
const draftTitle = async (query: Query = {}): Promise<unknown> =>
  (await draftPage.generateMetadata(pageOf(ID, query))).title;
const textOf = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

// The text between 2 texts. `undefined`: one of them is not there.
function between(text: string, start: string, end: string): string | undefined {
  const [, ...rest] = text.split(start);
  const parts = rest.join(start).split(end);
  return parts.length > 1 ? parts[0] : undefined;
}

// The names and the values of the controls of the form of an action.
function formOf(html: string, action: string): { form: string; values: Record<string, string> } {
  const form =
    Array.from(html.matchAll(/<form.*?<\/form>/gs), (match) => match[0]).find((text) =>
      text.includes(`name="action" value="${action}"`),
    ) ?? '';
  const values: Record<string, string> = {};
  for (const [input] of form.matchAll(/<input[^>]*>/g)) {
    const at = (name: string): string | undefined => between(input, ` ${name}="`, '"');
    if (at('type') === 'radio' && !input.includes(' checked=""')) continue;
    values[at('name') ?? ''] = at('value') ?? '';
  }
  return { form, values };
}
// The text of the error of a field.
const errorAt = (html: string, field: string): string =>
  (between(html, `<p class="rb-error-msg" id="${field}-error">`, '</p>') ?? '').replace(
    /<[^>]*>/g,
    '',
  );

describe('the forms of a draft', () => {
  it('TC-R1-108-47 (forms) 1 form for each part, with its token, the revision and the values', async () => {
    const html = await draftHtml();
    expect(html.match(/<form/g)).toHaveLength(5);
    for (const action of ['names', 'dates', 'edit-window', 'posts', 'fees'] as const) {
      const { form, values } = formOf(html, action);
      expect(form).toContain(`action="/drives/config-drafts/${ID}/act"`);
      expect(form).toContain('noValidate=""');
      expect(values).toMatchObject({ token: draftTokenOf(SESSION, ID, action), revision: '1' });
      // The link of an error and the answer of a save go to the section: it can take the focus.
      expect(html).toMatch(new RegExp(`<h2 id="${action}" tabindex="-1"[^>]*>`, 'i'));
    }
    expect(formOf(html, 'names').values).toMatchObject({
      'names-nameEn': 'KP &lt;b&gt;Constable&lt;/b&gt;',
      'names-nameBn': 'কলকাতা পুলিশ',
      'names-advertisementNo': 'KPCONS2024',
    });
    expect(formOf(html, 'dates').values).toMatchObject({
      'dates-opensAt': '2024-03-01T00:00:01',
      'dates-closesAt': '2024-03-29T23:59:59',
      'dates-ageReferenceDate-day': '01',
      'dates-ageReferenceDate-month': '01',
      'dates-ageReferenceDate-year': '2024',
    });
    // The input shows a time in the way of the browser, so the saved time is there as text too.
    expect(formOf(html, 'dates').form).toContain('1 March 2024, 12:00:01 am IST');
    expect(formOf(html, 'edit-window').values).toMatchObject({
      'edit-window-enabled': 'true',
      'edit-window-opensAt': '2024-04-01T00:00:00',
      'edit-window-closesAt': '2024-04-07T23:59:59',
      'edit-window-maxEdits': '1',
    });
    expect(formOf(html, 'posts').values).toMatchObject({
      rows: '1',
      'post-0-from': '0',
      'post-0-code': 'si',
      'post-0-nameEn': 'Sub-Inspector',
      'post-0-nameBn': 'সাব-ইন্সপেক্টর',
      'post-0-total': '1200',
    });
    expect(formOf(html, 'fees').values).toMatchObject({
      rows: '1',
      'fees-enabled': 'true',
      'fees-chargePaise': '23',
      'fee-0-id': 'fee_full',
      'fee-0-applicationFee': '150',
      'fee-0-processingCharge': '20.50',
    });
    // The state and the last writer stay for each reader.
    expect(detailsOf(html)).toMatchObject({ State: 'Open', 'Last writer': 'TAPAS GHOSH' });
  });

  it('TC-R1-108-48 (page) Enter saves: the first submit button of the posts is the save', async () => {
    const steps = (html: string): string[] =>
      Array.from(formOf(html, 'posts').form.matchAll(/<button[^>]*>/g), ([button]) => {
        expect(button).toContain('name="step"');
        expect(button).toContain('type="submit"');
        return / value="([^"]*)"/.exec(button)?.[1] ?? '';
      });
    expect(steps(await draftHtml())).toEqual(['save', 'add-row', 'remove-0']);
    // A typed text goes to the server as it is: no number input.
    expect(await draftHtml()).not.toContain('type="number"');
    show({ ...DRAFT, basic: { ...DRAFT.basic, posts: [], editWindow: null } });
    const html = await draftHtml();
    expect(steps(html)).toEqual(['add-row']);
    expect(formOf(html, 'posts').values).toMatchObject({ rows: '0' });
    expect(formOf(html, 'edit-window').values).toMatchObject({
      'edit-window-enabled': 'false',
      'edit-window-opensAt': '',
    });
  });

  it('TC-R1-108-47 (notice) the notice of a save is in the section of the save', async () => {
    const html = await draftHtml({ notice: 'dates-saved' });
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html.indexOf('The dates are saved.')).toBeGreaterThan(html.indexOf('id="dates"'));
    expect(html.indexOf('The dates are saved.')).toBeLessThan(html.indexOf('id="edit-window"'));
  });

  it('TC-R1-108-54 (closed) a draft that is not open has no form and no check', async () => {
    show({ ...DRAFT, state: 'discarded' });
    const html = await draftHtml(CHECK);
    expect(html).not.toMatch(/<(form|input|button)/);
    expect(html).not.toContain('check=1');
    expect(getDraftCheck).not.toHaveBeenCalled();
  });
});

describe('the discard page of a draft', () => {
  const discardHtml = async (query: Query = {}): Promise<string> =>
    renderToStaticMarkup(await discardPage.default(pageOf(ID, query)));
  const title = async (query: Query = {}): Promise<unknown> =>
    (await discardPage.generateMetadata(pageOf(ID, query))).title;
  const LINK = `<a class="rb-btn rb-btn-secondary" href="/drives/config-drafts/${ID}/discard">Discard this draft</a>`;

  it('TC-R1-108-59 (link) only a writer of an open draft sees the link', async () => {
    expect(await draftHtml()).toContain(LINK);
    signedIn(PA1);
    expect(await draftHtml()).not.toContain('/discard');
    signedIn(SA1);
    show({ ...DRAFT, state: 'discarded' });
    expect(await draftHtml()).not.toContain('/discard');
  });

  it('TC-R1-108-59 (page) the form has the reason, the revision and its token', async () => {
    show({ ...DRAFT, revision: 7 });
    const html = await discardHtml();
    expect(html).toContain(`action="/drives/config-drafts/${ID}/act"`);
    expect(html).toContain('<input type="hidden" name="action" value="discard"/>');
    expect(html).toContain('<input type="hidden" name="revision" value="7"/>');
    expect(html).toContain(`name="token" value="${draftTokenOf(SESSION, ID, 'discard')}"`);
    expect(html).toMatch(/<textarea[^>]*name="reason"/);
    expect(html).not.toContain('aria-invalid');
    expect(html).toContain('Draft of kp_cons_2027');
    expect(await title()).toBe('Discard this draft – WBPRB Admin Console');
  });

  it('TC-R1-108-59 (error) a missing reason of the closed list is at the field', async () => {
    const html = await discardHtml({ error: 'reason_required' });
    expect(html).toContain('<a href="#discard-reason">Enter the reason</a>');
    expect(html).toMatch(/<textarea[^>]*id="discard-reason"[^>]*aria-invalid="true"/);
    expect(await title({ error: 'reason_required' })).toMatch(/^Error: Discard this draft/);
    for (const error of ['<b>x</b>', 'reason_too_long', ['reason_required', 'x']]) {
      expect(await discardHtml({ error })).not.toContain('aria-invalid');
      expect(await title({ error })).toMatch(/^Discard this draft/);
    }
  });

  it('TC-R1-108-59 (closed) a draft that is not open has the text and no form', async () => {
    show({ ...DRAFT, state: 'discarded' });
    const html = await discardHtml({ error: 'reason_required' });
    expect(html).toContain('This draft is not open. You cannot discard it.');
    expect(html).not.toMatch(/<(form|input|textarea|button)/);
    expect(await title({ error: 'reason_required' })).toMatch(/^Discard this draft/);
  });

  it('TC-R1-108-59 (access) no write right: 403 with no call; a bad ID: 404', async () => {
    await expect(discardPage.default(pageOf('new'))).rejects.toThrow('notFound');
    await expect(discardPage.generateMetadata(pageOf('new'))).rejects.toThrow('notFound');
    signedIn(PA1);
    await expect(discardHtml()).rejects.toThrow('forbidden');
    await title();
    expect(getDraft).not.toHaveBeenCalled();
    signedIn(SA1);
    vi.mocked(getDraft).mockResolvedValue({ status: 'not_found' });
    await expect(discardHtml()).rejects.toThrow('notFound');
    await expect(title()).rejects.toThrow('notFound');
  });
});

describe('the warnings and the corrigendum of a draft', () => {
  it('TC-R1-108-52 (page) each warning has a sentence', async () => {
    expect(await draftHtml()).not.toContain('rb-notice-warning');
    show({
      ...DRAFT,
      warnings: [
        { code: 'closes_in_past' },
        { code: 'edit_window_no_fields' },
        { code: 'source_years' },
      ],
    });
    const html = await draftHtml();
    expect(html).toContain('The closing time is in the past.');
    expect(html).toContain('The edit window names no field, so a candidate cannot change');
    expect(html).toContain('can have fixed years of the source');
  });

  it('TC-R1-108-53 (page) the corrigendum steps only for a version above 1', async () => {
    const sentence = 'The system cannot yet apply a corrigendum to the applications (R1-54).';
    expect(await draftHtml()).not.toContain(sentence);
    show({ ...DRAFT, version: 2 });
    for (const person of [SA1, PA1]) {
      signedIn(person);
      const html = await draftHtml();
      expect(html).toContain(sentence);
      expect(html).toContain('<ol');
    }
  });
});

describe('the check of a draft', () => {
  it('TC-R1-108-44 (page) no result with no check, and a result names its revision', async () => {
    const plain = await draftHtml({ notice: 'names-saved' });
    expect(plain).toContain(`href="/drives/config-drafts/${ID}?check=1#check"`);
    expect(plain).not.toContain('This result is for revision');
    expect(plain).not.toContain('The check passed');
    expect(getDraftCheck).not.toHaveBeenCalled();

    checked({});
    const html = await draftHtml(CHECK);
    expect(html).toContain('The check passed');
    expect(html).toContain('This result is for revision 1 of the draft.');
    expect(detailsOf(html)).toMatchObject({
      'Candidates in the test': '195',
      Passed: '195',
      Failed: '0',
    });
    expect(html).not.toContain('A person must accept each changed result.');
    expect(await draftTitle(CHECK)).toBe('Draft of kp_cons_2027 – WBPRB Admin Console');
    // The same URL with a fragment does not load the page again.
    expect(html).toContain(`href="/drives/config-drafts/${ID}?check=1"`);
  });

  it('TC-R1-108-44 (page, changed) a result of another revision is not shown', async () => {
    checked({ revision: 2, ...invalid(configError('names.bn', 'missing_label')) });
    const html = await draftHtml(CHECK);
    expect(html).toContain('The draft changed during the check.');
    expect(html).not.toContain('This result is for revision');
    expect(html).not.toContain('rb-error-msg');
  });

  it('TC-R1-108-41 (page) a failed check says that a person must accept each changed result', async () => {
    checked({ status: 'failed', candidates: { total: 195, passed: 49, failed: 146, gaps: 0 } });
    for (const person of [SA1, PA1]) {
      signedIn(person);
      const html = await draftHtml(CHECK);
      expect(html).toContain('A person must accept each changed result.');
      expect(html).not.toContain('not built yet');
      expect(detailsOf(html)).toMatchObject({ Passed: '49', Failed: '146' });
    }
  });

  it('TC-R1-108-44 (page, no answer) the forms stay when the check gives no answer', async () => {
    vi.mocked(getDraftCheck).mockResolvedValue({ status: 'unavailable' });
    const html = await draftHtml(CHECK);
    expect(html).toContain('The check cannot be done now.');
    expect(html.match(/<form/g)).toHaveLength(5);
  });

  it('TC-R1-108-36 (page) a total error is at the post that the matrix entry names', async () => {
    const post = (code: string) => ({ code, nameEn: code, nameBn: 'পদ', total: 100 });
    show({
      ...DRAFT,
      basic: { ...DRAFT.basic, posts: [post('si'), post('lsi')], seatMatrixPosts: ['lsi', 'si'] },
    });
    checked(
      invalid(
        configError('seatMatrix.posts[0].vertical', 'seat_total_mismatch', {
          expected: 101,
          actual: 100,
        }),
      ),
    );
    const html = await draftHtml(CHECK);
    expect(errorAt(html, 'post-1-total')).toContain('The total of the post is 101');
    expect(errorAt(html, 'post-0-total')).toBe('');
    expect(html).toMatch(/<input[^>]*id="post-1-total"[^>]*aria-invalid="true"/);
    expect(html).toMatch(/<a href="#post-1-total">Post 2: total – The total of the post is 101/);
    expect(await draftTitle(CHECK)).toBe('Error: Draft of kp_cons_2027 – WBPRB Admin Console');
  });

  it('TC-R1-108-45 (page) each error is at its field and in the list, an equal one 1 time', async () => {
    checked(
      invalid(
        configError('advertisementNo', 'invalid_value'),
        configError('ageReferenceDate', 'invalid_date'),
        configError('editWindow.maxEdits', 'invalid_value'),
        configError('editWindow.opensAt', 'edit_before_close'),
        configError('names.bn', 'missing_label'),
        configError('posts', 'invalid_value'),
        configError('rules.age.referenceDate', 'invalid_date'),
        configError('rules.fee.rows[0].applicationFee', 'invalid_value'),
        configError('rules.form.fields[3].max', 'invalid_value'),
      ),
    );
    const html = await draftHtml(CHECK);
    const links = Array.from(html.matchAll(/<li><a href="#([^"]+)">/g), (match) => match[1]);
    expect(links).toEqual([
      'names-nameBn',
      'names-advertisementNo',
      'dates-ageReferenceDate-day',
      'edit-window-opensAt',
      'edit-window-maxEdits',
      'posts',
      'fee-0-applicationFee',
    ]);
    for (const link of links)
      expect(html).toMatch(new RegExp(`<(input|h2)[^>]* id="${link ?? ''}"`));
    for (const field of links.filter((link) => link !== 'dates-ageReferenceDate-day')) {
      expect(errorAt(html, field ?? ''), field).not.toBe('');
    }
    expect(errorAt(html, 'dates-ageReferenceDate')).toBe('Enter a date that is in the calendar.');
    // An error of another part: in the general list, with the place.
    expect(textOf(html)).toContain('at rules.form.fields[3].max: The value is not valid.');
    expect(html).toContain('The test candidates did not run.');

    // A reader has no input to go to: the same errors as text.
    signedIn(PA1);
    const read = await draftHtml(CHECK);
    expect(read).not.toContain('href="#');
    expect(textOf(read)).toContain('Bengali name – Enter the text.');
    expect(read).not.toMatch(/<(form|input|button)/);
  });

  it('TC-R1-108-46 (page) the same start of the application number is a warning', async () => {
    checked({
      warnings: [{ code: 'same_application_prefix', drive: 'kp_cons_2024', prefix: 'KC' }],
    });
    const html = await draftHtml(CHECK);
    expect(html).toContain('kp_cons_2024');
    expect(html).toContain('KC24');
    expect(html).toContain('The check passed');
  });
});

describe('the other parts of a draft', () => {
  it('TC-R1-108-51 (page) each part is a table with a caption, and there is no control', async () => {
    const html = await otherHtml();
    expect(html).toContain(TECHNICAL);
    expect(html).not.toMatch(/<(form|input|select|textarea|button)/);
    const captions = Array.from(html.matchAll(/<caption>(.*?)<\/caption>/g), (match) => match[1]);
    expect(captions).toEqual([
      'Age bands',
      'Eligibility rules',
      'Form sections',
      'Form fields',
      'Declarations',
    ]);
    for (const text of ['ব্যক্তিগত তথ্য', 'লিঙ্গ', 'তথ্য সত্য']) {
      expect(html).toContain(`<span lang="bn">${text}</span>`);
    }
    expect(html).toContain('This configuration has no documents.');
    expect(html).toContain('This configuration has no seat matrix.');
  });

  it('TC-R1-153-24 (page) the caption and the details of a document, and the date with a limit', async () => {
    const [field] = DRAFT.otherParts.fields;
    if (field === undefined) throw new Error('no field');
    show({
      ...DRAFT,
      otherParts: {
        ...DRAFT.otherParts,
        fields: [field, { ...field, id: 'ews_date', type: 'date', notFuture: true }],
        documents: [
          { id: 'madhyamik', label: { en: 'Admit card', bn: 'প্রবেশপত্র' } },
          {
            id: 'ews',
            label: { en: 'EWS certificate', bn: 'শংসাপত্র' },
            caption: { en: 'In the Annexure-C format.', bn: 'নির্দিষ্ট ফর্মে।' },
            details: ['ews_no', 'ews_date'],
          },
        ],
      },
    });
    const html = await otherHtml();
    for (const text of ['Not in the future', 'Caption', 'Details', 'ews_no, ews_date']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('In the Annexure-C format.');
    expect(html).toContain('<span lang="bn">নির্দিষ্ট ফর্মে।</span>');
  });

  it('TC-R1-108-51 (matrix) a matrix that does not load is not shown as absent', async () => {
    show({
      ...DRAFT,
      otherParts: { ...DRAFT.otherParts, seatMatrixState: 'hidden_by_errors' },
    });
    const html = await otherHtml();
    expect(html).toContain('The page shows the seat matrix after the errors of the check');
    expect(html).not.toContain('This configuration has no seat matrix.');
  });
});

// ---- The seat matrix. ----

const CATEGORIES = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];
const postCode = (index: number): string => `post_${String(index)}`;

// A matrix with 10 seats in each cell. The first cell of each kind has 1 seat.
function matrixWith(postCount: number, kindCount: number): DraftSeatMatrix {
  const kinds = Array.from({ length: kindCount }, (_, k) => ({
    code: k === 0 ? 'msp' : `kind_${String(k)}`,
    nameEn: k === 0 ? 'MSP' : `Kind <b>${String(k)}</b>`,
    nameBn: 'ধরন',
  }));
  return {
    present: true,
    categories: CATEGORIES,
    kinds,
    posts: Array.from({ length: postCount }, (_, p) => ({
      post: postCode(p),
      split: p === 1,
      cells: CATEGORIES.map((category, c) => ({
        category,
        seats: 10,
        horizontal: kinds.map(({ code }) => ({
          kind: code,
          seats: p === 0 && c === 0 ? 1 : null,
        })),
        gender: p === 1 ? { M: 0, F: 10, T: 0 } : null,
      })),
    })),
  };
}
const postsOf = (matrix: DraftSeatMatrix): DraftView['basic']['posts'] =>
  matrix.posts.map(({ post }, index) => ({
    code: post,
    nameEn: `Post <b>${String(index)}</b>`,
    nameBn: 'পদ',
    total: 60,
  }));

// The draft and its matrix. The file has the posts in the other order.
function showMatrix(matrix: DraftSeatMatrix, change: Partial<DraftMatrixView> = {}): void {
  const state = change.state ?? 'open';
  const seatMatrixPosts = matrix.posts.map(({ post }) => post).reverse();
  show({
    ...DRAFT,
    state,
    basic: { ...DRAFT.basic, posts: postsOf(matrix), seatMatrixPosts },
  });
  vi.mocked(getDraftMatrix).mockResolvedValue({
    status: 'ok',
    value: { revision: 1, state, matrix, ...change },
  });
}
const matrixHtml = async (query: Query = {}): Promise<string> =>
  renderToStaticMarkup(await matrixPage.default(pageOf(ID, query)));
const matrixTitle = async (query: Query = {}): Promise<unknown> =>
  (await matrixPage.generateMetadata(pageOf(ID, query))).title;

// What a browser sends for the form with its first submit button.
function sentBy(html: string): FormData {
  const { form } = formOf(html, 'seat-matrix');
  const data = new FormData();
  const decoded = (text: string): string =>
    text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"');
  for (const [input] of form.matchAll(/<input[^>]*>/g)) {
    if (input.includes('type="checkbox"') && !input.includes(' checked=""')) continue;
    const value = between(input, ' value="', '"') ?? '';
    data.append(between(input, ' name="', '"') ?? '', decoded(value));
  }
  const first = /<button[^>]*type="submit"[^>]*>/.exec(form)?.[0] ?? '';
  data.append(between(first, ' name="', '"') ?? '', between(first, ' value="', '"') ?? '');
  return data;
}

describe('the page of the seat matrix of a draft', () => {
  it('TC-R1-108-98 (page) 50 posts and 20 kinds can be saved from the page', async () => {
    const matrix = matrixWith(50, 20);
    showMatrix(matrix);
    const html = await matrixHtml();
    const { values, form } = formOf(html, 'seat-matrix');
    expect(form).toContain(`action="/drives/config-drafts/${ID}/act"`);
    expect(values).toMatchObject({
      token: draftTokenOf(SESSION, ID, 'seat-matrix'),
      revision: '1',
      posts: '50',
      kinds: '20',
    });
    const typed = seatFormOf(sentBy(html));
    if (typed === undefined) throw new Error('the page sends a bad form');
    expect(typed.step).toBe('save');
    expect(seatFormErrors(typed)).toEqual([]);
    expect(seatInputOf(typed)).toEqual({ kinds: matrix.kinds, posts: matrix.posts });
    // Only an empty field of a kind is good: 0 seats.
    expect(html).toMatch(/<input[^>]*id="seat-0-0-seats"[^>]*required=""/);
    expect(html).not.toMatch(/<input[^>]*id="seat-0-0-h-0"[^>]*required=""/);
    // Each input that a person can see has its label.
    const labels = new Set(Array.from(html.matchAll(/<label[^>]* for="([^"]*)"/g), (m) => m[1]));
    const wrapped = Array.from(html.matchAll(/<label(?:(?!<\/label>).)*<input/gs)).length;
    const inputs = Array.from(html.matchAll(/<input[^>]*>/g), (m) => m[0]).filter(
      (input) => !input.includes('type="hidden"'),
    );
    expect(inputs.length).toBe(20 * 3 + 50 * 6 * 24 + 50);
    const own = inputs.filter((input) => labels.has(between(input, ' id="', '"')));
    expect(own.length + wrapped).toBe(inputs.length);
  });

  it('TC-R1-108-63 (page) the page says how many seats a removal takes, before the removal', async () => {
    showMatrix(matrixWith(2, 2));
    const html = await matrixHtml();
    expect(html).toContain('This removes 1 seat of MSP.');
    expect(html).toContain('This removes 1 seat of Kind &lt;b&gt;1&lt;/b&gt;.');
    expect(html).toMatch(/<button[^>]*value="remove-kind-0"[^>]*>Remove MSP<\/button>/);
    // "Add a kind" gives 1 more row, up to 21.
    expect(formOf(html, 'seat-matrix').values.kinds).toBe('2');
    const { values, form } = formOf(await matrixHtml({ rows: '3' }), 'seat-matrix');
    expect(values).toMatchObject({ kinds: '3', 'seat-kind-2-code': '' });
    expect(form).not.toContain('id="seat-0-0-h-2"');
    // The code and the names of a stored kind are not optional; an empty new row is not sent.
    for (const name of ['code', 'nameEn', 'nameBn']) {
      const inputOf = (k: number) =>
        Array.from(form.matchAll(/<input[^>]*>/g), (m) => m[0]).find((input) =>
          input.includes(` id="seat-kind-${String(k)}-${name}"`),
        );
      expect(inputOf(1), `stored ${name}`).toContain(' required=""');
      expect(inputOf(2), `new ${name}`).toContain(' id=');
      expect(inputOf(2), `new ${name}`).not.toContain(' required');
    }
    expect(form).toContain('value="add-kind"');
    expect((await matrixHtml({ rows: '21' })).match(/value="add-kind"/g)).toBeNull();
    expect(formOf(await matrixHtml({ rows: '22' }), 'seat-matrix').values.kinds).toBe('2');
  });

  it('TC-R1-108-100 (page) the matrix with an error stays, with 39 and the error at its post', async () => {
    const matrix = matrixWith(2, 1);
    const cell = matrix.posts[0]?.cells[0];
    if (cell === undefined) throw new Error('no cell');
    cell.seats = 39;
    showMatrix(matrix);
    const total = { expected: 60, actual: 89 };
    // The post is the second entry of the file.
    checked(
      invalid(
        configError('names.en', 'missing_label'),
        configError('seatMatrix.posts[1].vertical', 'seat_total_mismatch', total),
        configError('seatMatrix.posts[1].vertical.SC.seats', 'missing'),
      ),
    );
    const html = await matrixHtml(CHECK);
    expect(formOf(html, 'seat-matrix').values['seat-0-0-seats']).toBe('39');
    expect(html).toContain('id="seat-1-5-seats"');
    expect(textOf(errorAt(html, 'seat-0'))).toMatch(/60.*89/);
    expect(errorAt(html, 'seat-1')).toBe('');
    expect(html).toMatch(/<input[^>]*id="seat-0-1-seats"[^>]*aria-invalid="true"/);
    expect(html).toContain('<a href="#seat-0">');
    expect(html).toContain('<a href="#seat-0-1-seats">');
    // The error of the other part is not hidden, and it is not here.
    expect(html).toContain('The draft also has errors that are not of the seat matrix.');
    expect(await matrixTitle(CHECK)).toBe('Error: Seat matrix – WBPRB Admin Console');
    expect(await matrixTitle()).toBe('Seat matrix – WBPRB Admin Console');

    checked({});
    expect(await matrixHtml(CHECK)).toContain('The check found no error in the seat matrix.');
    checked({ revision: 2 });
    expect(await matrixHtml(CHECK)).toContain('The draft changed during the check.');
    vi.mocked(getDraftCheck).mockResolvedValue({ status: 'unavailable' });
    expect(await matrixHtml(CHECK)).toContain('The check cannot be done now.');
  });

  it('TC-R1-108-64 (page) 5 posts are open; 6 are folded, and the one with an error is open', async () => {
    showMatrix(matrixWith(5, 1));
    expect(await matrixHtml()).not.toContain('<details');
    showMatrix(matrixWith(6, 1));
    // The entry 0 of the file is the last post of the page.
    checked(invalid(configError('seatMatrix.posts[0].vertical.UR.seats', 'missing')));
    const html = await matrixHtml(CHECK);
    const folds = Array.from(html.matchAll(/<details[^>]*>/g), (match) => match[0]);
    expect(folds.map((fold) => fold.includes(' open=""'))).toEqual([
      false,
      false,
      false,
      false,
      false,
      true,
    ]);
    const names = Array.from(html.matchAll(/<summary[^>]*>(.*?)<\/summary>/gs), (match) =>
      textOf(match[1] ?? '').trim(),
    );
    expect(names[5]).toBe('Post &lt;b&gt;5&lt;/b&gt; (post_5): total 60');
  });

  it('TC-R1-108-63 (notice) a save shows its notice; a query of no notice shows none', async () => {
    showMatrix(matrixWith(1, 0));
    checked({});
    const html = await matrixHtml({ notice: 'seat-matrix-saved', check: '1' });
    expect(html).toContain('The seat matrix is saved.');
    expect(html).toContain('There are no kinds.');
    expect(await matrixHtml({ notice: 'x' })).not.toContain('role="status"');
  });

  it('TC-R1-108-54 (matrix) a reader and a closed draft have the values and no control', async () => {
    const matrix = matrixWith(6, 1);
    showMatrix(matrix, { state: 'sent' });
    const closed = await matrixHtml(CHECK);
    signedIn(PA1);
    showMatrix(matrix);
    for (const html of [closed, await matrixHtml(CHECK)]) {
      expect(html).not.toMatch(/<(form|input|select|textarea|button)/);
      expect(html).toContain('<td class="rb-num">10</td>');
      expect(html).toContain('MSP');
    }
    expect(getDraftCheck).not.toHaveBeenCalled();
    showMatrix({ ...matrix, present: false });
    expect(await matrixHtml()).toContain('This configuration has no seat matrix.');
  });

  it('TC-R1-108-99 (page) with no posts, or 2 posts with 1 code, the matrix has no form', async () => {
    const matrix = matrixWith(2, 1);
    const [first] = matrix.posts;
    if (first === undefined) throw new Error('no post');
    for (const posts of [[], [first, first], [{ ...first, post: '' }]]) {
      showMatrix({ ...matrix, posts });
      const html = await matrixHtml();
      expect(html).not.toContain('<form');
      expect(html).toContain('Correct the posts of the draft first');
    }
  });

  it('TC-R1-108-55 (matrix) an ID that is not a UUID gives 404 with no call', async () => {
    await expect(matrixPage.default(pageOf('new'))).rejects.toThrow('notFound');
    expect(getDraftMatrix).not.toHaveBeenCalled();
  });

  it('TC-R1-108-88 (page) the draft and the menu page have the link; only a writer has the menu page', async () => {
    const link = `href="/drives/config-drafts/${ID}/seat-matrix"`;
    expect(await draftHtml()).toContain(link);
    const list = async (): Promise<string> => renderToStaticMarkup(await seatListPage.default());
    const html = await list();
    expect(html).toContain(link);
    expect(html).toContain('KP &lt;b&gt;Constable&lt;/b&gt;');
    vi.mocked(getDrafts).mockResolvedValue({ status: 'ok', value: { drafts: [] } });
    expect(await list()).toContain('No open drafts');
    vi.mocked(getDrafts).mockClear();
    signedIn(PA1);
    expect(await draftHtml()).toContain(link);
    await expect(list()).rejects.toThrow('forbidden');
    expect(getDrafts).not.toHaveBeenCalled();
  });
});
