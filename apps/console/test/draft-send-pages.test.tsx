// The pages of the changed results and of the send of a configuration draft (R1-108 Task 21), and
// the state of the request on the page of the draft, with the answers of the admin group replaced.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { MeView } from '../lib/admin-api.server.js';
import { DRAFT_TEXT } from '../lib/draft-messages.js';
import type {
  DraftCheckView,
  DraftResultsView,
  DraftView,
  SendRequest,
} from '../lib/draft-view.js';
import { draftTokenOf } from '../lib/form-token.server.js';
import { encodeStaff } from '../lib/staff-context.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  getDraft: vi.fn(),
  getDraftCheck: vi.fn(),
  getDraftResults: vi.fn(),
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

const { getDraft, getDraftCheck, getDraftResults } = await import('../lib/admin-api.server.js');
const draftPage = await import('../app/drives/config-drafts/[id]/page.js');
const resultsPage = await import('../app/drives/config-drafts/[id]/results/page.js');
const sendPage = await import('../app/drives/config-drafts/[id]/send/page.js');

const SESSION = 'A'.repeat(43);
const ID = '3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const REQUEST = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const PAGE = `/drives/config-drafts/${ID}`;
const COMMAND = 'pnpm --filter @prb/db cli create-drive kp_cons_2027';
const NOW = new Date('2026-12-25T10:12:00.000Z');

const me = (id: string, role: string): MeView => ({
  id,
  email: `${id}@prb.example.test`,
  name: id,
  role,
  passwordMustChange: false,
  permissions: [],
});
const SA1 = me('sa1', 'super_admin');
const PA1 = me('pa1', 'prb_admin');

const DRAFT: DraftView = {
  id: ID,
  driveCode: 'kp_cons_2027',
  version: 1,
  state: 'open',
  revision: 4,
  names: { en: 'KP Constable', bn: 'কলকাতা পুলিশ' },
  source: { driveCode: 'kp_cons_2024', version: 1 },
  createdBy: { id: 'sa1', name: 'RINA DAS' },
  createdAt: '2026-12-08T09:00:00.000Z',
  updatedBy: { id: 'sa2', name: 'TAPAS GHOSH' },
  updatedAt: '2026-12-08T09:10:00.000Z',
  writers: [],
  basic: {
    names: { en: 'KP Constable', bn: 'কলকাতা পুলিশ' },
    advertisementNo: 'KPCONS2024',
    opensAt: '2024-03-01T00:00:01+05:30',
    closesAt: '2024-03-29T23:59:59+05:30',
    ageReferenceDate: '2024-01-01',
    editWindow: null,
    posts: [],
    seatMatrixPosts: null,
    esahaj: { enabled: false, chargePaise: null },
    feeRows: [],
  },
  otherParts: {
    ageBands: [],
    eligibilityRules: [],
    sections: [],
    fields: [],
    documents: [],
    declarations: [],
    seatMatrix: null,
    seatMatrixState: 'none',
  },
  warnings: [],
  request: null,
  database: 'ready',
  newerVersion: null,
};
const QUEUED: SendRequest = {
  id: REQUEST,
  state: 'queued',
  version: 1,
  requestedBy: { id: 'sa1', name: 'RINA DAS' },
  requestedAt: '2026-12-25T10:00:00.000Z',
  finishedAt: null,
  resultCode: null,
  expectedVersion: null,
  versionStored: false,
};
const CHECK: DraftCheckView = {
  id: ID,
  revision: 4,
  status: 'passed',
  contentHash: 'b'.repeat(64),
  errors: [],
  candidates: { total: 195, passed: 195, failed: 0, gaps: 0 },
  warnings: [],
};
const RESULTS: DraftResultsView = {
  revision: 4,
  total: 195,
  gaps: 0,
  changed: [
    {
      id: 'c32-61-01',
      note: 'Table 61 <b>row</b>',
      changes: [
        { path: 'fee.esahaj', old: null, new: 2300 },
        { path: 'fee.online', old: 15000, new: 16050 },
      ],
    },
    {
      id: 'c32-61-02',
      note: '',
      changes: [
        { path: 'overall', old: 'eligible', new: 'not_eligible' },
        {
          path: 'rules',
          old: [
            { ruleId: 'education', outcome: 'meets' },
            { ruleId: 'age', outcome: 'meets' },
          ],
          new: [
            { ruleId: 'education', outcome: 'meets' },
            { ruleId: 'age', outcome: 'does_not_meet' },
          ],
        },
      ],
    },
  ],
};

type Query = Record<string, string>;
const signedIn = (staff: MeView): void => {
  requestHeaders.set('x-prb-staff', encodeStaff(staff));
};
const propsOf = (id: string, query: Query = {}) => ({
  params: Promise.resolve({ id }),
  searchParams: Promise.resolve(query),
});
const htmlOf = async (page: typeof draftPage, query: Query = {}): Promise<string> =>
  renderToStaticMarkup(await page.default(propsOf(ID, query)));
const titleOf = async (page: typeof draftPage, query: Query = {}): Promise<unknown> =>
  (await page.generateMetadata(propsOf(ID, query))).title;
const show = (change: Partial<DraftView>): void => {
  vi.mocked(getDraft).mockResolvedValue({ status: 'ok', value: { ...DRAFT, ...change } });
};
const checked = (change: Partial<DraftCheckView>): void => {
  vi.mocked(getDraftCheck).mockResolvedValue({ status: 'ok', value: { ...CHECK, ...change } });
};
const results = (change: Partial<DraftResultsView>): void => {
  vi.mocked(getDraftResults).mockResolvedValue({ status: 'ok', value: { ...RESULTS, ...change } });
};
const textOf = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replaceAll('&quot;', '"')
    .replaceAll('&#x27;', "'")
    .replace(/\s+/g, ' ');
const CONTROLS = /<(form|input|textarea|button)/;

// The form of an action, or ''.
const formOf = (html: string, action: string): string =>
  Array.from(html.matchAll(/<form.*?<\/form>/gs), (match) => match[0]).find((text) =>
    text.includes(`name="action" value="${action}"`),
  ) ?? '';
const expectForm = (form: string, action: 'accept' | 'send' | 'cancel' | 'next-version'): void => {
  expect(form).toContain(`action="${PAGE}/act" method="post"`);
  expect(form).toContain(`name="token" value="${draftTokenOf(SESSION, ID, action)}"`);
  expect(form).toContain('name="revision" value="4"');
};

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  signedIn(SA1);
  show({});
  checked({});
  results({});
});
afterEach(() => {
  vi.useRealTimers();
  requestHeaders.clear();
  vi.mocked(getDraft).mockReset();
  vi.mocked(getDraftCheck).mockReset();
  vi.mocked(getDraftResults).mockReset();
});

describe('the page of the changed results', () => {
  it('TC-R1-108-66 (page) each result has its ID, its note, and the old and the new value', async () => {
    for (const person of [SA1, PA1]) {
      signedIn(person);
      const html = await htmlOf(resultsPage);
      const text = textOf(html);
      expect(text).toContain('2 of 195 test candidates have another result');
      expect(html).toContain('Table 61 &lt;b&gt;row&lt;/b&gt;');
      for (const part of [
        'c32-61-01',
        'c32-61-02',
        'Online fee : old result ₹150, new result ₹160.50',
        'e-Sahaj fee : old result Not tested, new result ₹23',
        'Overall result : old result eligible, new result not_eligible',
      ]) {
        expect(text, part).toContain(part);
      }
      // Of a long list only the entries that are different.
      expect(text).toContain('Rules : old result ruleId: age, outcome: meets, new result');
      expect(text).not.toContain('education');
    }
    expect(await titleOf(resultsPage)).toBe('Changed results – WBPRB Admin Console');
  });

  it('TC-R1-108-67 (page) a super admin has 1 form with a box for each result and 1 reason', async () => {
    const form = formOf(await htmlOf(resultsPage), 'accept');
    expectForm(form, 'accept');
    for (const id of ['c32-61-01', 'c32-61-02']) {
      expect(form).toContain(`<input type="checkbox" name="id" value="${id}"/>`);
      expect(form).toContain(`<input type="hidden" name="shown" value="${id}"/>`);
    }
    expect(form.match(/<textarea/g)).toHaveLength(1);
    // Enter in a box uses the first button: only the marked results.
    const steps = Array.from(form.matchAll(/<button[^>]*value="(\w+)" name="step"/g), (m) => m[1]);
    expect(steps).toEqual(['selected', 'all']);
    expect(textOf(form)).toContain('Accept all 2 results');
    // The page has no way to type a person (TC-R1-108-71).
    expect(form).not.toMatch(/<input[^>]*type="text"/);

    const error = await htmlOf(resultsPage, { error: 'reason_required' });
    expect(error).toContain('<a href="#accept-reason">Enter the reason</a>');
    expect(error).toMatch(/<textarea[^>]*id="accept-reason"[^>]*aria-invalid="true"/);
    expect(await titleOf(resultsPage, { error: 'reason_required' })).toMatch(/^Error: /);
    expect(await htmlOf(resultsPage, { error: 'other' })).not.toContain('aria-invalid');
  });

  it('TC-R1-108-67 (page, limit) the second button has at most the results of 1 accept', async () => {
    const changed = Array.from({ length: 1001 }, (_, i) => ({
      id: `c-${String(i)}`,
      note: '',
      changes: [],
    }));
    results({ changed, total: 1001 });
    const form = formOf(await htmlOf(resultsPage), 'accept');
    expect(form.match(/type="checkbox"/g)).toHaveLength(1001);
    expect(form.match(/name="shown"/g)).toHaveLength(1000);
    expect(textOf(form)).toContain('Accept the first 1,000 results');
  });

  it('TC-R1-108-66 (page, no form) a reader and a draft that is not open have the list only', async () => {
    signedIn(PA1);
    expect(await htmlOf(resultsPage)).not.toMatch(CONTROLS);
    signedIn(SA1);
    show({ state: 'sent', request: QUEUED });
    const html = await htmlOf(resultsPage, { error: 'reason_required' });
    expect(html).not.toMatch(CONTROLS);
    expect(html).toContain('c32-61-01');
    expect(html).toContain('This draft is not open. You cannot accept a result.');
    expect(await titleOf(resultsPage, { error: 'reason_required' })).not.toMatch(/^Error/);
  });

  it('TC-R1-108-70 (page) a gap or an error gives a text and no form', async () => {
    results({ changed: null, gaps: 3 });
    const gaps = await htmlOf(resultsPage);
    expect(gaps).toContain('Some groups of candidates have no age band or no fee row.');
    expect(gaps).not.toMatch(CONTROLS);
    results({ changed: null, total: 0 });
    const errors = await htmlOf(resultsPage);
    expect(errors).toContain('The draft has errors');
    expect(errors).toContain(`href="${PAGE}?check=1"`);
    expect(errors).not.toMatch(CONTROLS);
  });

  it('TC-R1-108-68 (page) with nothing to accept the page says so, with the notice of the accept', async () => {
    results({ changed: [] });
    const html = await htmlOf(resultsPage, { notice: 'accept-saved' });
    expect(html).toContain('The results are accepted.');
    expect(html).toContain('Each test candidate has the expected result.');
    expect(html).toContain(`href="${PAGE}/send"`);
    expect(html).not.toMatch(CONTROLS);
  });
});

describe('the page of the send', () => {
  it('TC-R1-108-115 the page shows the state of the drive database before the send', async () => {
    for (const person of [SA1, PA1]) {
      signedIn(person);
      const seen: string[] = [];
      for (const database of ['none', 'creating', 'failed', 'ready'] as const) {
        show({ database });
        const html = await htmlOf(sendPage);
        const text = textOf(html);
        seen.push(text);
        // The operator step is a text: no button makes a database, and no host and no login name.
        expect(html.split(COMMAND)).toHaveLength(database === 'none' ? 2 : 1);
        expect(text.replaceAll('@prb/db', '')).not.toMatch(/prb_|localhost|127\.0\.0\.1|postgres/i);
        expect(html).not.toContain('create-drive"');
        const buttons = Array.from(html.matchAll(/<button[^>]*>(.*?)<\/button>/gs), (m) =>
          textOf(m[1] ?? '').trim(),
        );
        expect(buttons).toEqual(person === SA1 ? ['Send the draft'] : []);
      }
      expect(seen[0]).toContain('An operator must make the database of the drive first');
      expect(seen[0]).toContain('Then send the draft again.');
      for (const index of [1, 2]) {
        expect(seen[index]).toContain(
          'The database of the drive is not ready. An operator must read entry 28 of the runbook.',
        );
      }
      expect(seen[3]).toContain('The database of the drive is ready.');
    }
  });

  it('TC-R1-108-105 (page) the form has the reason and an empty code field with its rule', async () => {
    const form = formOf(await htmlOf(sendPage), 'send');
    expectForm(form, 'send');
    expect(form).toMatch(/<textarea[^>]*id="send-reason"[^>]*name="reason"/);
    const code = /<input[^>]*name="code"[^>]*>/.exec(form)?.[0] ?? '';
    expect(code).toContain('autoComplete="one-time-code"');
    expect(code).not.toContain('value=');
    expect(textOf(form)).toContain(
      'Type the code of your authenticator app when your last code is older than 5 minutes.',
    );
    const error = await htmlOf(sendPage, { error: 'reason_required' });
    expect(error).toContain('<a href="#send-reason">Enter the reason</a>');
    expect(await titleOf(sendPage, { error: 'reason_required' })).toBe(
      'Error: Send the draft – WBPRB Admin Console',
    );
    expect(await titleOf(sendPage)).toBe('Send the draft – WBPRB Admin Console');
  });

  it('TC-R1-108-72 (page) the check of the present state comes first: not passed gives no form', async () => {
    checked({ status: 'failed', candidates: { total: 195, passed: 45, failed: 150, gaps: 0 } });
    const failed = await htmlOf(sendPage);
    expect(textOf(failed)).toContain('150 of 195 test candidates have another result');
    expect(failed).toContain(`href="${PAGE}/results"`);
    checked({ revision: 5 });
    const changed = await htmlOf(sendPage);
    expect(changed).toContain('The draft changed during the check.');
    vi.mocked(getDraftCheck).mockResolvedValue({ status: 'unavailable' });
    const none = await htmlOf(sendPage);
    expect(none).toContain('The check cannot be done now.');
    for (const html of [failed, changed, none]) {
      expect(html).toContain('You can send the draft after the check passed.');
      expect(html).not.toMatch(CONTROLS);
    }
    expect(await titleOf(sendPage, { error: 'reason_required' })).not.toMatch(/^Error/);
  });

  it('TC-R1-108-76 (page) a sent draft says that it waits, with no form of the send and no check', async () => {
    show({ state: 'sent', request: QUEUED });
    const html = await htmlOf(sendPage);
    expect(html).toContain('The draft waits for the record');
    expect(formOf(html, 'send')).toBe('');
    expect(getDraftCheck).not.toHaveBeenCalled();
    const draft = await htmlOf(draftPage, { notice: 'closed' });
    expect(draft).toContain('This draft is not open. Nothing changed.');
    expect(draft).toContain('The draft waits for the record');
  });

  it('TC-R1-108-55 (send) an ID that is not a UUID gives 404 with no call', async () => {
    for (const page of [resultsPage, sendPage]) {
      await expect(page.default(propsOf('new'))).rejects.toThrow('notFound');
      await expect(page.generateMetadata(propsOf('new'))).rejects.toThrow('notFound');
    }
    expect(getDraft).not.toHaveBeenCalled();
    vi.mocked(getDraft).mockResolvedValue({ status: 'not_found' });
    for (const page of [resultsPage, sendPage]) {
      await expect(page.default(propsOf(ID))).rejects.toThrow('notFound');
      await expect(page.generateMetadata(propsOf(ID))).rejects.toThrow('notFound');
    }
  });
});

describe('the state of the request on the page of the draft', () => {
  it('TC-R1-108-116 each result code has what happened, what to do next and who does it', async () => {
    const codes = Object.entries(DRAFT_TEXT.requestResults);
    expect(codes).toHaveLength(15);
    for (const person of [SA1, PA1]) {
      signedIn(person);
      for (const [resultCode, { what, next, who }] of codes) {
        for (const state of ['refused', 'failed'] as const) {
          const expectedVersion = resultCode === 'version_gap' ? 3 : null;
          show({ request: { ...QUEUED, state, resultCode, expectedVersion } });
          const html = await htmlOf(draftPage);
          const text = textOf(html);
          for (const part of [what, next, who]) expect(text, resultCode).toContain(part);
          expect(text).toContain('The draft is open again. Nothing is recorded.');
          expect(html).not.toContain(resultCode);
          expect(text.includes('The next version of the drive is 3.')).toBe(
            resultCode === 'version_gap',
          );
          expect(formOf(html, 'cancel')).toBe('');
        }
      }
      show({ request: { ...QUEUED, state: 'failed', resultCode: 'new_code' } });
      const text = textOf(await htmlOf(draftPage));
      expect(text).toContain('Give the request ID to the technical team.');
      expect(text).toContain(REQUEST);
      expect(text).not.toContain('new_code');
    }
  });

  it('TC-R1-108-116 (wait) the time of the send, the wait and the cancel; PA1 has no action', async () => {
    show({ state: 'sent', request: QUEUED });
    const own = await htmlOf(draftPage, { notice: 'send-saved' });
    for (const text of [
      'The draft is sent.',
      'Waits for 12 minutes',
      '3:30:00 pm IST',
      'RINA DAS',
    ]) {
      expect(own).toContain(text);
    }
    const form = formOf(own, 'cancel');
    expectForm(form, 'cancel');
    expect(form).toContain(`<input type="hidden" name="requestId" value="${REQUEST}"/>`);
    expect(textOf(form)).toContain('Cancel the send');
    // A new load shows the new state, also with no script.
    expect(own).toContain(`href="${PAGE}"`);

    signedIn(PA1);
    const other = await htmlOf(draftPage);
    expect(other).toContain('Waits for 12 minutes');
    expect(other).not.toMatch(CONTROLS);
    signedIn(SA1);
    show({ state: 'sent', request: { ...QUEUED, state: 'running' } });
    expect(formOf(await htmlOf(draftPage), 'cancel')).toBe('');
  });

  it('TC-R1-108-139 a recorded version whose request waits: no cancel, and the page says why', async () => {
    show({ state: 'sent', request: { ...QUEUED, versionStored: true }, newerVersion: 1 });
    for (const page of [draftPage, sendPage]) {
      const html = await htmlOf(page);
      expect(formOf(html, 'cancel')).toBe('');
      expect(textOf(html)).not.toContain('You can cancel the send');
      expect(textOf(html)).toContain(
        'Version 1 is recorded, so nobody can cancel the send. The system ends the request in some minutes.',
      );
      expect(html).toContain(`href="${PAGE}"`);
    }
    // The refusal of a page that was open before the record.
    const old = await htmlOf(draftPage, { notice: 'send-closed' });
    expect(textOf(old)).toContain(
      'The send cannot be cancelled now: the record started, the version is recorded, or a newer send is there. Nothing changed.',
    );
  });

  it('TC-R1-108-116 (end) the recorded version has a link, and a discarded draft has no result', async () => {
    show({ state: 'recorded', request: { ...QUEUED, state: 'recorded' } });
    const html = await htmlOf(draftPage);
    expect(html).toContain('Version 1 is recorded.');
    expect(html).toContain('href="/drives/kp_cons_2027/versions/1"');
    show({
      state: 'discarded',
      request: { ...QUEUED, state: 'refused', resultCode: 'invalid_config' },
    });
    expect(await htmlOf(draftPage)).not.toContain('The draft is open again.');
  });

  it('TC-R1-108-106 (page) the notice of a cancel and of a move is on the page with the forms', async () => {
    show({ request: { ...QUEUED, state: 'cancelled' } });
    expect(await htmlOf(draftPage, { notice: 'cancel-saved' })).toContain(
      'The send is cancelled. The draft is open again.',
    );
    expect(await htmlOf(draftPage, { notice: 'next-version-saved' })).toContain(
      'The draft has the next version number now.',
    );
  });

  it('TC-R1-108-66 (link) the draft page has the links to the results and to the send', async () => {
    for (const person of [SA1, PA1]) {
      signedIn(person);
      const html = await htmlOf(draftPage);
      expect(html).toContain(`href="${PAGE}/results"`);
      expect(html).toContain(`href="${PAGE}/send"`);
    }
  });
});

describe('a newer version of the drive', () => {
  const OWN = { driveCode: 'kp_cons_2024', version: 1 };

  it('TC-R1-108-110 (page) the source, the versions that are not in the draft, and the compare', async () => {
    show({ driveCode: 'kp_cons_2024', version: 3, source: OWN, newerVersion: 2 });
    for (const person of [SA1, PA1]) {
      signedIn(person);
      for (const page of [draftPage, sendPage]) {
        const html = await htmlOf(page);
        expect(html).toContain(
          'This draft comes from version 1. It does not contain the changes of version 2.',
        );
        expect(html).toContain('href="/drives/kp_cons_2024/compare?from=1&amp;to=2"');
        expect(formOf(html, 'next-version')).toBe('');
      }
    }
    show({ driveCode: 'kp_cons_2024', version: 5, source: OWN, newerVersion: 4 });
    expect(await htmlOf(sendPage)).toContain('It does not contain the changes of versions 2 to 4.');
  });

  it('TC-R1-108-109 (page) a version that is taken gives "Bring to version" for a writer', async () => {
    show({ driveCode: 'kp_cons_2024', version: 2, source: OWN, newerVersion: 2 });
    const form = formOf(await htmlOf(draftPage), 'next-version');
    expectForm(form, 'next-version');
    expect(textOf(form)).toContain('Bring to version 3');
    signedIn(PA1);
    expect(await htmlOf(draftPage)).not.toContain('Bring to version');
    // While the recorder ends the request, its own version is there: it is not a newer one.
    signedIn(SA1);
    show({
      ...{ driveCode: 'kp_cons_2024', version: 2, source: OWN, newerVersion: 2 },
      ...{ state: 'sent', request: { ...QUEUED, state: 'running' } },
    });
    expect(await htmlOf(draftPage)).not.toMatch(/Bring to version|does not contain/);
  });

  it('TC-R1-108-110 (page, other drive) a draft from another drive must be discarded', async () => {
    show({ newerVersion: 1 });
    for (const page of [draftPage, sendPage]) {
      const html = await htmlOf(page);
      expect(html).toContain(
        'Version 1 of this drive exists now. Discard this draft and start a new one from version 1.',
      );
      expect(html).toContain('href="/drives/kp_cons_2027/versions/1"');
      expect(html).not.toContain('Bring to version');
    }
  });
});
