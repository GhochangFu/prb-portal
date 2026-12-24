// The pages of the configuration drafts (R1-108), with the answers of the admin group replaced.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { MeView, VersionView } from '../lib/admin-api.server.js';
import type { DraftView } from '../lib/draft-view.js';
import { draftTokenOf } from '../lib/form-token.server.js';
import { encodeStaff } from '../lib/staff-context.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  getVersion: vi.fn(),
  getDrafts: vi.fn(),
  getDraft: vi.fn(),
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

const { getDraft, getDrafts, getVersion } = await import('../lib/admin-api.server.js');
const listPage = await import('../app/drives/config-drafts/page.js');
const startPage = await import('../app/drives/config-drafts/new/page.js');
const draftPage = await import('../app/drives/config-drafts/[id]/page.js');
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
    expect(detailsOf(html).State).toBe('Discarded');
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
