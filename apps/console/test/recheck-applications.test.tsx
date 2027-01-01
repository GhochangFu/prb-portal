// The re-check of the submitted applications in the console (R1-92): the counts, the tick for the
// applications that came after the list, and the run that works or failed.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { MeView, RecheckView, VersionView } from '../lib/admin-api.server.js';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT } from '../lib/messages.js';
import { encodeStaff } from '../lib/staff-context.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  getVersion: vi.fn(),
  getRecheck: vi.fn(),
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

const { getRecheck, getVersion } = await import('../lib/admin-api.server.js');
const versionPage = await import('../app/drives/[code]/versions/[version]/page.js');
const recheckPage = await import('../app/drives/[code]/versions/[version]/recheck/page.js');
const publishPage = await import('../app/drives/[code]/versions/[version]/publish/page.js');

const CODE = 'kp_cons_2024';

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

const VIEW: VersionView = {
  driveCode: CODE,
  names: { en: 'KP Constable / Lady Constable 2024', bn: 'কলকাতা পুলিশ' },
  publishedVersion: 1,
  version: 2,
  state: 'awaiting_recheck',
  contentHash: 'a'.repeat(64),
  recordedAt: '2026-12-08T09:00:00.000Z',
  preparedBy: { id: 'sa1', name: 'RINA DAS' },
  preparedAt: '2026-12-08T09:10:00.000Z',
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

const RECHECK: RecheckView = {
  recheckId: '12',
  driveCode: CODE,
  fromVersion: 1,
  toVersion: 2,
  state: 'awaiting_approval',
  madeAt: '2026-12-08T10:00:00.000Z',
  checked: 1200,
  notEligibleCount: 0,
  feeChangedCount: 0,
  otherVersionCount: 0,
  total: 1234,
  cancelled: 34,
  undecided: 0,
  late: 0,
  changedSince: 0,
  notEligible: [],
  feeChanges: [],
};

const params = Promise.resolve({ code: CODE, version: '2' });
const searchOf = (notice?: string) => Promise.resolve(notice === undefined ? {} : { notice });

function signedIn(staff: MeView): void {
  requestHeaders.set('x-prb-staff', encodeStaff(staff));
}

beforeEach(() => {
  vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: VIEW });
  vi.mocked(getRecheck).mockResolvedValue({ status: 'ok', value: RECHECK });
});

afterEach(() => {
  requestHeaders.clear();
  vi.mocked(getVersion).mockReset();
  vi.mocked(getRecheck).mockReset();
});

async function recheckHtml(recheck: Partial<RecheckView> = {}, notice?: string): Promise<string> {
  vi.mocked(getRecheck).mockResolvedValue({ status: 'ok', value: { ...RECHECK, ...recheck } });
  return renderToStaticMarkup(
    await recheckPage.default({ params, searchParams: searchOf(notice) }),
  );
}

async function versionHtml(view: Partial<VersionView>): Promise<string> {
  vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: { ...VIEW, ...view } });
  return renderToStaticMarkup(await versionPage.default({ params, searchParams: searchOf() }));
}

describe('the counts of the re-check page', () => {
  it('TC-R1-92-60 the page shows how many applications exist and how many were checked', async () => {
    signedIn(PA1);
    const html = await recheckHtml();
    expect(html).toContain('Submitted applications in the drive: 1,234');
    expect(html).toContain('Applications checked: 1,200');
    expect(html).toContain('Cancelled by PRB (not checked): 34');
    expect(html).toContain(
      'Changes under an older version after this list (submitted, edited or cancelled): 0',
    );
    expect(html).toContain(
      'Each application is compared with the version that it was submitted under',
    );
    // Only when there is one.
    expect(html).not.toContain('no clear result');
    expect(html).not.toContain('Checked at the approval');
    expect(html).not.toContain('another configuration version');
  });

  it('TC-R1-92-60 (warnings) not decided, late and changed applications', async () => {
    signedIn(PA1);
    const html = await recheckHtml({ undecided: 1, late: 2000, changedSince: null });
    expect(html).toContain(DRIVE_TEXT.undecided('1'));
    expect(html).toContain('Checked at the approval, because they changed after the list: 2,000');
    expect(html).toContain(DRIVE_TEXT.changedSinceUnknown);
  });

  it('TC-R1-92-60 (old list) the total is not known, and the page never shows 0', async () => {
    signedIn(PA1);
    const html = await recheckHtml({
      total: null,
      checked: 6,
      otherVersionCount: 2,
      changedSince: null,
    });
    expect(html).toContain(DRIVE_TEXT.totalUnknown);
    expect(html).toContain('Applications of another configuration version (not checked): 2');
    expect(html).not.toContain('Cancelled by PRB');
    expect(html).not.toContain(DRIVE_TEXT.changedSinceUnknown);
    // The tick cannot help an old list.
    expect(html).not.toContain('name="includeLate"');
  });
});

describe('the tick of the approval', () => {
  it('TC-R1-92-61 the tick is there and is not set, only in the approval form', async () => {
    signedIn(PA1);
    const html = await recheckHtml();
    const forms = Array.from(html.matchAll(/<form[^>]*>.*?<\/form>/g), (match) => match[0]);
    const withTick = forms.filter((form) => form.includes('name="includeLate"'));
    expect(withTick).toHaveLength(1);
    expect(withTick[0]).toContain('value="recheck-approve"');
    const box = /<input[^>]*name="includeLate"[^>]*>/.exec(html)?.[0] ?? '';
    expect(box).toContain('type="checkbox"');
    expect(box).toContain('value="yes"');
    expect(box).not.toContain('checked');
    expect(html).toContain(DRIVE_TEXT.includeLateHint);
    expect(html).toContain('name="recheckId" value="12"');
  });

  it('TC-R1-92-61 (notice) a list that is old shows its notice on the page of the tick', async () => {
    signedIn(PA1);
    expect(await recheckHtml({}, 'recheck_stale')).toContain(TEXT.recheckStale);
    expect(await recheckHtml({}, 'recheck_too_many_late')).toContain(TEXT.recheckTooManyLate);
  });
});

describe('the run of a re-check', () => {
  const RUNNING = {
    state: 'running',
    checked: 250000,
    total: 1000000,
    startedAt: '2026-12-08T04:30:00.000Z',
    failure: null,
  } as const;

  it('TC-R1-92-62 the version page shows the progress and a link to load it again', async () => {
    signedIn(SA1);
    const html = await versionHtml({ state: 'approved', recheckRun: RUNNING });
    expect(html).toContain('2,50,000 of 10,00,000 applications are checked');
    expect(html).toContain('8 December 2026, 10:00:00 am IST');
    expect(html).toMatch(
      /<a [^>]*href="\/drives\/kp_cons_2024\/versions\/2"[^>]*>Load this page again/,
    );
  });

  it('TC-R1-92-62 (failed) each reason has its text, and no text says 0 applications', async () => {
    signedIn(SA1);
    for (const failure of [
      'source_unavailable',
      'application_unreadable',
      'version_unreadable',
      'version_changed',
      'interrupted',
      'internal',
    ] as const) {
      const html = await versionHtml({
        state: 'approved',
        recheckRun: { ...RUNNING, state: 'failed', failure, checked: 0, total: 0 },
      });
      expect(html, failure).toContain(DRIVE_WORDS.recheckFailure[failure]);
      expect(html, failure).toContain(DRIVE_TEXT.runNoList);
      expect(html, failure).not.toContain('0 of 0');
      // The publish is possible again.
      expect(html, failure).toContain(`href="/drives/${CODE}/versions/2/publish"`);
    }
    // A code that is not known has a general text.
    const html = await versionHtml({
      recheckRun: { ...RUNNING, state: 'failed', failure: 'new_code' },
    });
    expect(html).toContain(DRIVE_WORDS.recheckFailure.internal);
    expect(html).not.toContain('new_code');
  });

  it('TC-R1-92-65 no publish button while a run works', async () => {
    signedIn(SA1);
    for (const state of ['approved', 'awaiting_recheck']) {
      const html = await versionHtml({ state, recheckRun: RUNNING });
      expect(html, state).not.toContain('/versions/2/publish"');
      expect(html, state).toContain(TEXT.recheckRunning);
      vi.mocked(getVersion).mockResolvedValue({
        status: 'ok',
        value: { ...VIEW, state, recheckRun: RUNNING },
      });
      const confirm = renderToStaticMarkup(await publishPage.default({ params }));
      expect(confirm, state).not.toContain('<form');
      expect(confirm, state).toContain(TEXT.recheckRunning);
    }
  });
});
