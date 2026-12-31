// R1-161, pull request 2: the badges, the row links and the filter bars of the list pages, and the
// name of the drive on the dashboard. Rendered on the server with no browser.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditChainTable } from '../components/audit/AuditChainTable.js';
import { AuditEventTable } from '../components/audit/AuditEventTable.js';
import { AuditFilterForm } from '../components/audit/AuditFilterForm.js';
import { RequestTable } from '../components/contact/RequestTable.js';
import { DashboardFigures } from '../components/dashboard/DashboardFigures.js';
import { QueueFilterForm } from '../components/duplicates/QueueFilterForm.js';
import { QueueTable } from '../components/duplicates/QueueTable.js';
import { HoldTable } from '../components/holds/HoldTable.js';
import { MasterTable } from '../components/master-data/MasterTable.js';
import { MessageResults } from '../components/messages/MessageResults.js';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { AuditItem, DriveList, MeView, StatisticsBody } from '../lib/admin-api.server.js';
import { EMPTY_FORM } from '../lib/audit-view.js';
import { encodeStaff } from '../lib/staff-context.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  getAuditEvents: vi.fn(),
  getDashboardDrives: vi.fn(),
  getDriveStatistics: vi.fn(),
  getDrives: vi.fn(),
}));
const requestHeaders = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve({ get: (name: string) => requestHeaders.get(name) ?? null }),
  cookies: () => Promise.resolve({ get: (name: string) => ({ name, value: 'A'.repeat(43) }) }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined }),
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  forbidden: () => {
    throw new Error('forbidden');
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

const { getAuditEvents, getDashboardDrives, getDrives, getDriveStatistics } =
  await import('../lib/admin-api.server.js');
const auditPage = await import('../app/audit-log/page.js');
const dashboardPage = await import('../app/dashboard/page.js');

const ID = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const AT = '2026-12-08T10:00:00.000Z';

function badges(html: string): [string, string][] {
  return Array.from(
    html.matchAll(/<span class="rb-badge rb-badge-(\w+)">(.*?)<\/span>/g),
    (m) => [m[1] ?? '', m[2] ?? ''] as [string, string],
  );
}

// The visible text of each link: with no part for a screen reader.
function shown(html: string): string[] {
  return Array.from(html.matchAll(/<a [^>]*>(.*?)<\/a>/g), (m) =>
    (m[1] ?? '').replace(/<span class="rb-sr">.*?<\/span>/g, '').replace(/<[^>]*>/g, ''),
  );
}

describe('the rows of the lists', () => {
  it('TC-R1-161-19 and -20 the duplicate queue', () => {
    const party = { registrationNo: 'R26-000001', name: 'A', fatherName: null, motherName: null };
    const row = (status: string) => ({
      id: ID,
      status,
      detectedAt: AT,
      score: 95,
      accounts: [party, { ...party, registrationNo: 'R26-000002' }] as [typeof party, typeof party],
    });
    const html = renderToStaticMarkup(
      <QueueTable items={[row('open'), row('duplicate'), row('not_duplicate'), row('zz')]} />,
    );
    expect(badges(html)).toEqual([
      ['warning', 'Open'],
      ['info', 'Same person (linked)'],
      ['neutral', 'Not the same person'],
      ['neutral', 'Unknown'],
    ]);
    expect(shown(html)).toEqual(['View', 'View', 'View', 'View']);
  });

  it('TC-R1-161-19 the held applications', () => {
    const party = {
      applicationNo: 'KS26000001',
      name: 'A',
      registrationNo: 'R26-000001',
      submittedAt: AT,
    };
    const html = renderToStaticMarkup(
      <HoldTable
        drive="kpsi26"
        items={[{ id: ID, heldAt: AT, trigger: 'x', held: party, valid: party }]}
      />,
    );
    expect(shown(html)).toEqual(['View']);
    expect(html).toContain('View<span class="rb-sr"> the hold of KS26000001</span>');
  });

  it('TC-R1-161-19 the audit log', () => {
    const item = { id: '102', recordedAt: AT, actorRole: 'anonymous', action: 'x' } as AuditItem;
    const html = renderToStaticMarkup(
      <AuditEventTable items={[item]} source="event" db="central" />,
    );
    expect(shown(html)).toEqual(['View']);
  });

  it('TC-R1-161-19 and -20 the master data', () => {
    const row = {
      list: 'states' as const,
      version: '1',
      nameEn: 'A',
      nameBn: 'ক',
      parent: null,
      district: null,
      commissionerate: null,
    };
    const html = renderToStaticMarkup(
      <MasterTable
        list="states"
        items={[
          { ...row, code: 'IN-WB', active: true },
          { ...row, code: 'IN-ZZ', active: false },
        ]}
      />,
    );
    expect(badges(html)).toEqual([
      ['success', 'Active'],
      ['neutral', 'Inactive'],
    ]);
    expect(shown(html)).toEqual(['Open', 'Open']);
  });

  it('TC-R1-161-19 and -20 the contact change requests', () => {
    const row = (state: string, endReason: string | null = null) => ({
      id: ID,
      registrationNo: 'R26-000001',
      bothLost: false,
      lost: 'mobile',
      state,
      endReason,
      requestedByName: 'A',
      requestedAt: AT,
      completableFrom: AT,
      expiresAt: AT,
    });
    const states = ['waiting', 'completed', 'cancelled', 'refused', 'expired'];
    const html = renderToStaticMarkup(
      <RequestTable
        caption="Requests"
        items={
          [...states.map((s) => row(s)), row('invalid', 'replaced')] as unknown as Parameters<
            typeof RequestTable
          >[0]['items']
        }
      />,
    );
    expect(badges(html).map(([tone]) => tone)).toEqual([
      'warning',
      'success',
      'neutral',
      'danger',
      'neutral',
      'danger',
    ]);
    expect(html).toContain('Replaced by a new request');
    expect(new Set(shown(html))).toEqual(new Set(['R26-000001']));
  });

  it('TC-R1-161-20 the result of an audit chain', () => {
    const chain = (status: string | null) => ({
      database: 'central',
      driveCode: null,
      table: 'audit_event',
      anchorState: 'not_recorded',
      lastAnchorAt: null,
      lastCheck:
        status === null
          ? null
          : { status, checkedAt: AT, firstCheckedSeq: '1', reason: null, firstBrokenSeq: null },
    });
    const html = renderToStaticMarkup(
      <AuditChainTable
        chains={
          ['ok', 'broken', 'unavailable', 'zz', null].map(chain) as unknown as Parameters<
            typeof AuditChainTable
          >[0]['chains']
        }
      />,
    );
    expect(badges(html)).toEqual([
      ['success', 'OK'],
      ['danger', 'Broken'],
      ['danger', 'Not reachable'],
      ['neutral', 'zz'],
      ['neutral', 'No data'],
    ]);
  });

  it('TC-R1-161-20 the sent messages', () => {
    const item = (status: string) => ({
      queuedAt: AT,
      channel: 'sms',
      recipient: '9876500001',
      subject: null,
      text: 'A',
      textState: 'shown',
      codeEndsAt: null,
      status,
      errorCode: null,
      provider: null,
      providerMessageId: null,
      templateCode: 't',
    });
    const html = renderToStaticMarkup(
      <MessageResults
        answer={
          {
            items: ['sent', 'failed', 'expired', 'zz'].map(item),
            more: false,
          } as unknown as Parameters<typeof MessageResults>[0]['answer']
        }
      />,
    );
    expect(badges(html)).toEqual([
      ['success', 'Sent'],
      ['danger', 'Failed'],
      ['neutral', 'Expired, not sent'],
      ['neutral', 'Unknown'],
    ]);
  });
});

describe('the number of the filters in use', () => {
  const inUse = (html: string): string =>
    (/<summary[^>]*>(.*?)<\/summary>/.exec(html)?.[1] ?? '').replace(/<[^>]*>/g, '');

  it('TC-R1-161-22 counts each filter that is not the default', () => {
    const audit = (values: Partial<typeof EMPTY_FORM>, timeInUse = false) =>
      renderToStaticMarkup(
        <AuditFilterForm
          values={{ ...EMPTY_FORM, ...values }}
          databases={['central', 'kpsi26']}
          errors={[]}
          timeInUse={timeInUse}
        />,
      );
    // The console fills the 2 times of the last 24 hours: they are not a filter of a person.
    const range = { fromIst: '2026-12-08T11:30', toIst: '2026-12-08T15:30' };
    expect(inUse(audit({}))).toBe('Filters');
    expect(inUse(audit(range))).toBe('Filters');
    expect(inUse(audit(range, true))).toBe('Filters 1 in use');
    expect(inUse(audit({ db: 'kpsi26', action: 'x', source: 'change' }))).toBe('Filters 3 in use');

    const queue = (page: Parameters<typeof QueueFilterForm>[0]['page']) =>
      renderToStaticMarkup(<QueueFilterForm page={page} drives={['kpsi26']} />);
    expect(inUse(queue({ status: 'open', drive: null, age: null }))).toBe('Filters');
    expect(inUse(queue({ status: 'duplicate', drive: 'kpsi26', age: '7' }))).toBe(
      'Filters 3 in use',
    );
  });
});

describe('the audit log when the list cannot load', () => {
  it('TC-R1-161-22 the time range of the person still counts as a filter', async () => {
    vi.mocked(getAuditEvents).mockResolvedValue({ status: 'unavailable' });
    const render = async (query: Record<string, string>): Promise<string> =>
      renderToStaticMarkup(await auditPage.default({ searchParams: Promise.resolve(query) }));
    expect(await render({ from: AT, to: '2026-12-08T11:00:00.000Z' })).toContain('1 in use');
    expect(await render({})).not.toContain('in use');
    vi.resetAllMocks();
  });
});

const STATS: StatisticsBody = {
  driveCode: 'kpsi26',
  calculatedAt: AT,
  applications: 200,
  byStage: [{ value: 'application', count: 200 }],
  byState: [
    { value: 'submitted', count: 150 },
    { value: 'draft', count: 50 },
  ],
  byCategory: [],
  byGender: [],
  byDistrict: [],
  byPost: [],
};

describe('the dashboard', () => {
  it('TC-R1-161-28 each count has a bar, and 0 applications have none', () => {
    const render = (stats: StatisticsBody): string =>
      renderToStaticMarkup(<DashboardFigures state={{ kind: 'figures', stats }} now={AT} />);
    const html = render(STATS);
    expect(html).not.toContain('style=');
    const bars = Array.from(
      html.matchAll(/<svg[^>]*aria-hidden="true"[^>]*><rect[^>]*width="(\d+)"/g),
    );
    expect(bars.map((m) => m[1])).toEqual(['100', '75', '25']);
    expect(render({ ...STATS, applications: 0, byStage: [], byState: [] })).not.toContain('<svg');
  });

  const staff = (role: string): MeView => ({
    id: 'a1',
    email: 'a1@prb.example.test',
    name: 'A',
    role,
    passwordMustChange: false,
    permissions: [],
  });
  const drive = (names: DriveList['drives'][number]['names']): DriveList => ({
    drives: [
      {
        driveCode: 'kpsi26',
        driveState: 'ready',
        names,
        publishedVersion: 1,
        inProgress: null,
        latestVersion: 1,
      },
    ],
  });
  async function page(): Promise<string> {
    const node = await dashboardPage.default({
      searchParams: Promise.resolve({ drive: 'kpsi26' }),
    });
    return renderToStaticMarkup(node);
  }

  beforeEach(() => {
    requestHeaders.set('x-prb-staff', encodeStaff(staff('super_admin')));
    vi.mocked(getDashboardDrives).mockResolvedValue({
      status: 'ok',
      value: { drives: [{ driveCode: 'kpsi26' }] },
    } as Awaited<ReturnType<typeof getDashboardDrives>>);
    vi.mocked(getDriveStatistics).mockResolvedValue({ status: 'ok', value: STATS });
  });
  afterEach(() => {
    requestHeaders.clear();
    vi.resetAllMocks();
  });

  it('TC-R1-161-26 shows the name of the drive beside its code', async () => {
    vi.mocked(getDrives).mockResolvedValue({
      status: 'ok',
      value: drive({ en: 'Sub-Inspector 2026', bn: 'সাব-ইন্সপেক্টর ২০২৬' }),
    });
    const html = await page();
    expect(html).toContain('<h2>Drive kpsi26</h2>');
    expect(html).toContain('Sub-Inspector 2026');
    expect(html).toContain('<span lang="bn">সাব-ইন্সপেক্টর ২০২৬</span>');
  });

  it('TC-R1-161-27 shows the code when there is no name or the second answer is an error', async () => {
    for (const answer of [
      { status: 'ok', value: drive(null) },
      { status: 'ok', value: { drives: [] } },
      { status: 'forbidden' },
      { status: 'unauthorized' },
      { status: 'unavailable' },
    ] as Awaited<ReturnType<typeof getDrives>>[]) {
      vi.mocked(getDrives).mockResolvedValue(answer);
      const html = await page();
      expect(html).toContain('<h2>Drive kpsi26</h2>');
      expect(html).toContain('Applications by stage');
      expect(html).not.toContain('rb-console-drive-name');
    }
  });

  it('TC-R1-161-27 does not hold back the figures for a slow list of drives', async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(getDrives).mockReturnValue(new Promise(() => undefined));
      let html = '';
      void page().then((text) => {
        html = text;
      });
      await vi.advanceTimersByTimeAsync(2000);
      expect(html).toContain('Applications by stage');
      expect(html).not.toContain('rb-console-drive-name');
    } finally {
      vi.useRealTimers();
    }
  });

  it('TC-R1-161-27 does not ask for the drives when the staff member has no right to them', async () => {
    requestHeaders.set('x-prb-staff', encodeStaff(staff('verification_officer')));
    const html = await page();
    expect(html).toContain('<h2>Drive kpsi26</h2>');
    expect(getDrives).not.toHaveBeenCalled();
  });
});
