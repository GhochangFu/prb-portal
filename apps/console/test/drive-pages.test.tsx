// The title and the form errors of the version page and the re-check page (R1-29), with the
// answers of the admin group replaced. The title starts with "Error: " only when the page shows
// the form of the error, and the error shows at the field of the form that was sent.
import { createHmac } from 'node:crypto';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { MeView, RecheckView, VersionView } from '../lib/admin-api.server.js';
import { TEXT } from '../lib/messages.js';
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
const driveNotFound = await import('../app/drives/[code]/not-found.js');
const versionNotFound = await import('../app/drives/[code]/versions/[version]/not-found.js');
const recheckNotFound =
  await import('../app/drives/[code]/versions/[version]/recheck/not-found.js');

const CODE = 'kp_cons_2024';
// The session cookie of the mock of next/headers.
const SESSION = 'A'.repeat(43);
const VERSION_TITLE = 'Configuration version – WBPRB Admin Console';
const RECHECK_TITLE = 'Re-check of the applications – WBPRB Admin Console';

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
const SA2 = me('sa2', 'super_admin');
const PA1 = me('pa1', 'prb_admin');

const VIEW: VersionView = {
  driveCode: CODE,
  names: { en: 'KP Constable / Lady Constable 2024', bn: 'কলকাতা পুলিশ' },
  publishedVersion: 1,
  version: 2,
  state: 'prepared',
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
  checked: 0,
  notEligibleCount: 0,
  feeChangedCount: 0,
  otherVersionCount: 0,
  total: 0,
  cancelled: 0,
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

async function versionTitle(notice?: string): Promise<unknown> {
  return (await versionPage.generateMetadata({ params, searchParams: searchOf(notice) })).title;
}

async function recheckTitle(notice?: string): Promise<unknown> {
  return (await recheckPage.generateMetadata({ params, searchParams: searchOf(notice) })).title;
}

describe('the title of the version page', () => {
  it('TC-R1-29-76 (title) "Error: " only when the refusal form with the error is on the page', async () => {
    signedIn(SA2);
    expect(await versionTitle('reason_required')).toBe(`Error: ${VERSION_TITLE}`);
    expect(await versionTitle('reason_too_long')).toBe(`Error: ${VERSION_TITLE}`);
    expect(await versionTitle('approved')).toBe(VERSION_TITLE);
    expect(await versionTitle()).toBe(VERSION_TITLE);
    // The error of the approval form of a re-check is not on this page.
    expect(await versionTitle('approval_reason_too_long')).toBe(VERSION_TITLE);

    // The preparer and a PRB admin get no refusal form.
    for (const staff of [SA1, PA1]) {
      signedIn(staff);
      expect(await versionTitle('reason_required'), staff.id).toBe(VERSION_TITLE);
    }
    // The state moved on: no refusal form.
    signedIn(SA2);
    vi.mocked(getVersion).mockResolvedValue({
      status: 'ok',
      value: { ...VIEW, state: 'refused' },
    });
    expect(await versionTitle('reason_required')).toBe(VERSION_TITLE);
    // An answer that is not 200 gives the page of the answer, not a title with "Error: ".
    vi.mocked(getVersion).mockResolvedValue({ status: 'unavailable' });
    expect(await versionTitle('reason_required')).toBe(VERSION_TITLE);
  });
});

// The title of a module of a page (undefined: the module has no metadata of its own).
function titleOf(module: { metadata?: { title?: unknown } }): unknown {
  return module.metadata?.title;
}

describe('the title of the not-found pages', () => {
  it('TC-R1-29-80 (title) each not-found page of a drive has its own title', () => {
    // Without its own metadata, a 404 page has the title of the page module or of the layout.
    expect(titleOf(driveNotFound)).toBe('Drive not found – WBPRB Admin Console');
    expect(titleOf(versionNotFound)).toBe('Version not found – WBPRB Admin Console');
    expect(titleOf(recheckNotFound)).toBe('Re-check not found – WBPRB Admin Console');
  });

  it('TC-R1-29-80 (title) the metadata of a page that is not found calls notFound()', async () => {
    // Next.js uses the metadata of not-found.tsx only when the metadata of the page calls
    // notFound(). A version or a re-check that the admin group does not know:
    signedIn(SA1);
    vi.mocked(getVersion).mockResolvedValue({ status: 'not_found' });
    await expect(versionTitle()).rejects.toThrow('notFound');
    vi.mocked(getRecheck).mockResolvedValue({ status: 'not_found' });
    await expect(recheckTitle()).rejects.toThrow('notFound');
    // A version that is not a version number: no call to the admin group.
    vi.mocked(getVersion).mockClear();
    vi.mocked(getRecheck).mockClear();
    const text = Promise.resolve({ code: CODE, version: 'abc' });
    await expect(
      versionPage.generateMetadata({ params: text, searchParams: searchOf() }),
    ).rejects.toThrow('notFound');
    await expect(
      recheckPage.generateMetadata({ params: text, searchParams: searchOf() }),
    ).rejects.toThrow('notFound');
    expect(getVersion).not.toHaveBeenCalled();
    expect(getRecheck).not.toHaveBeenCalled();
  });
});

// The label and the text of each row of the details of the version page.
function detailsOf(html: string): Record<string, string> {
  return Object.fromEntries(
    Array.from(html.matchAll(/<dt>(.*?)<\/dt><dd>(.*?)<\/dd>/g), (match) => [
      match[1] ?? '',
      (match[2] ?? '').replace(/<[^>]*>/g, ''),
    ]),
  );
}

describe('the details of the version page', () => {
  async function versionHtml(view: VersionView): Promise<string> {
    signedIn(PA1);
    vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: view });
    return renderToStaticMarkup(await versionPage.default({ params, searchParams: searchOf() }));
  }

  it('TC-R1-29-89 (page) the publish request and the live time are 2 rows', async () => {
    const requested = detailsOf(
      await versionHtml({
        ...VIEW,
        state: 'awaiting_recheck',
        publishedBy: { id: 'sa2', name: 'TAPAS GHOSH' },
        publishedAt: '2026-12-08T05:30:00.000Z',
        liveAt: null,
      }),
    );
    expect(requested['Publish requested by']).toBe('TAPAS GHOSH, 8 December 2026, 11:00:00 am IST');
    // It never went live: "None".
    expect(requested['Went live']).toBe('None');
    expect(requested).not.toHaveProperty('Published by');

    const live = detailsOf(
      await versionHtml({
        ...VIEW,
        state: 'published',
        publishedBy: { id: 'sa2', name: 'TAPAS GHOSH' },
        publishedAt: '2026-12-08T05:30:00.000Z',
        liveAt: '2026-12-08T06:30:00.000Z',
      }),
    );
    expect(live['Publish requested by']).toBe('TAPAS GHOSH, 8 December 2026, 11:00:00 am IST');
    expect(live['Went live']).toBe('8 December 2026, 12:00:00 pm IST');

    const prepared = detailsOf(await versionHtml(VIEW));
    expect(prepared['Publish requested by']).toBe('None');
    expect(prepared['Went live']).toBe('None');
  });
});

describe('the confirm page of the publish', () => {
  async function publishHtml(state: string): Promise<string> {
    vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: { ...VIEW, state } });
    return renderToStaticMarkup(await publishPage.default({ params }));
  }

  it('TC-R1-29-86 (publish page) the form is on the page for approved and awaiting_recheck', async () => {
    signedIn(SA1);
    const approved = await publishHtml('approved');
    expect(approved).toContain('<form');
    expect(approved).toContain(`>${TEXT.publish}</button>`);
    expect(approved).not.toContain(TEXT.publishNotNow);
    // A version that waits for the re-check approval: publish again to make a new list.
    const renew = await publishHtml('awaiting_recheck');
    expect(renew).toContain('<form');
    expect(renew).toContain(`>${TEXT.publishAgain}</button>`);
    expect(renew).toContain(TEXT.publishAgainExplain);
    expect(renew).not.toContain(TEXT.publishNotNow);
    // Each other state: no form.
    for (const state of ['prepared', 'published', 'recheck_refused']) {
      const html = await publishHtml(state);
      expect(html, state).not.toContain('<form');
      expect(html, state).toContain(TEXT.publishNotNow);
    }
    // No config.publish: no form.
    signedIn(PA1);
    expect(await publishHtml('awaiting_recheck')).not.toContain('<form');
  });
});

describe('the re-check page', () => {
  it('TC-R1-29-85 (title) "Error: " only when the decision forms are on the page', async () => {
    signedIn(PA1);
    expect(await recheckTitle('reason_required')).toBe(`Error: ${RECHECK_TITLE}`);
    expect(await recheckTitle('approval_reason_too_long')).toBe(`Error: ${RECHECK_TITLE}`);
    expect(await recheckTitle('recheck_refused')).toBe(RECHECK_TITLE);

    signedIn(SA1);
    expect(await recheckTitle('reason_required')).toBe(RECHECK_TITLE);

    signedIn(PA1);
    vi.mocked(getRecheck).mockResolvedValue({
      status: 'ok',
      value: { ...RECHECK, state: 'refused' },
    });
    expect(await recheckTitle('reason_required')).toBe(RECHECK_TITLE);
  });

  async function recheckHtml(notice: string): Promise<string> {
    signedIn(PA1);
    return renderToStaticMarkup(
      await recheckPage.default({ params, searchParams: searchOf(notice) }),
    );
  }

  // The attributes of the reason field with the id.
  function fieldOf(html: string, id: string): string {
    const field = Array.from(html.matchAll(/<textarea[^>]*>/g), (match) => match[0]).find((tag) =>
      tag.includes(` id="${id}"`),
    );
    expect(field, id).toBeDefined();
    return field ?? '';
  }

  it('TC-R1-29-77 (no JavaScript) a too long approval reason shows its error at the approval field', async () => {
    const html = await recheckHtml('approval_reason_too_long');
    expect(fieldOf(html, 'recheck-approve-reason')).toContain('aria-invalid="true"');
    expect(fieldOf(html, 'recheck-refuse-reason')).not.toContain('aria-invalid');
    expect(html).toContain('href="#recheck-approve-reason"');
    expect(html).not.toContain('href="#recheck-refuse-reason"');
    expect(html).toContain('The reason must be 1000 characters or fewer');
  });

  it('TC-R1-29-85 (no JavaScript) a refusal reason error shows at the refusal field', async () => {
    const html = await recheckHtml('reason_required');
    expect(fieldOf(html, 'recheck-refuse-reason')).toContain('aria-invalid="true"');
    expect(fieldOf(html, 'recheck-approve-reason')).not.toContain('aria-invalid');
    expect(html).toContain('href="#recheck-refuse-reason"');
    expect(html).not.toContain('href="#recheck-approve-reason"');
  });
});

describe('the re-check page of a person of the version (R1-108)', () => {
  it('TC-R1-108-136 (page) the page says why, with no code and no error in the title', async () => {
    signedIn(PA1);
    const page = await recheckPage.default({ params, searchParams: searchOf('took_part') });
    const html = renderToStaticMarkup(page);
    expect(html).toContain('role="status"');
    expect(html).toContain(
      'You prepared, approved or published this version. Another PRB admin must approve its re-check.',
    );
    expect(html).not.toContain('took_part');
    expect(html).not.toContain('aria-invalid');
    expect(await recheckTitle('took_part')).toBe(RECHECK_TITLE);
  });
});

describe('the re-check page of a writer of the draft (R1-108)', () => {
  it('TC-R1-108-130 (console) the page says why, with no code and no error in the title', async () => {
    signedIn(PA1);
    const page = await recheckPage.default({ params, searchParams: searchOf('changed_draft') });
    const html = renderToStaticMarkup(page);
    expect(html).toContain('role="status"');
    expect(html).toContain(CHANGED_DRAFT);
    expect(html).not.toContain('changed_draft');
    expect(html).not.toContain('aria-invalid');
    expect(await recheckTitle('changed_draft')).toBe(RECHECK_TITLE);
  });
});

const CHANGED_DRAFT =
  'You changed or sent the draft of this version. Another person must approve it.';
const NO_APPROVER =
  'No active super admin can approve this version, because each one prepared it or changed its draft. Another super admin account is necessary.';
const EACH_STATE = [
  'recorded',
  'prepared',
  'approved',
  'refused',
  'awaiting_recheck',
  'recheck_refused',
  'published',
  'superseded',
  'withdrawn',
];

describe('the version page of a version from a draft (R1-108)', () => {
  async function pageHtml(staff: MeView, change: Partial<VersionView>): Promise<string> {
    signedIn(staff);
    vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: { ...VIEW, ...change } });
    return renderToStaticMarkup(await versionPage.default({ params, searchParams: searchOf() }));
  }

  it('TC-R1-108-113 (page) a writer sees why there is no Approve and no Refuse', async () => {
    const left = await pageHtml(SA2, { decision: { mine: 'writer', anySuperAdminLeft: true } });
    expect(formsOf(left)).toEqual([]);
    expect(left).toContain(CHANGED_DRAFT);
    expect(left).not.toContain(NO_APPROVER);

    const none = await pageHtml(SA2, { decision: { mine: 'writer', anySuperAdminLeft: false } });
    expect(formsOf(none)).toEqual([]);
    expect(none).toContain(CHANGED_DRAFT);
    expect(none).toContain(NO_APPROVER);

    // The preparer sees the text of the preparer, and that nobody is left.
    const own = await pageHtml(SA1, { decision: { mine: 'preparer', anySuperAdminLeft: false } });
    expect(own).toContain(TEXT.ownVersion);
    expect(own).not.toContain(CHANGED_DRAFT);
    expect(own).toContain(NO_APPROVER);

    const other = await pageHtml(SA2, { decision: { mine: null, anySuperAdminLeft: true } });
    expect(formsOf(other).map(([action]) => action)).toEqual(['approve', 'refuse']);
    expect(other).not.toContain(CHANGED_DRAFT);
  });

  it('TC-R1-108-125 (page) the source, and the versions that it does not contain, in each state', async () => {
    const origin = { sourceDrive: CODE, sourceVersion: 1 };
    const compare = `href="/drives/${CODE}/compare?from=1&amp;to=3"`;
    for (const staff of [SA1, PA1]) {
      for (const state of EACH_STATE) {
        const html = await pageHtml(staff, { version: 4, state, origin });
        expect(html, state).toContain('This version comes from version 1 of kp_cons_2024.');
        expect(html, state).toContain('It does not contain the changes of versions 2 to 3.');
        expect(html, state).toContain(compare);
        expect(html, state).toContain('Compare version 1 and version 3');
      }
    }
    // 1 version between.
    const one = await pageHtml(SA1, { version: 3, origin });
    expect(one).toContain('It does not contain the changes of version 2.');
    // The version before this one, or another drive: only the source.
    for (const [version, source] of [
      [2, origin],
      [1, { sourceDrive: 'wbp_cons_2024', sourceVersion: 1 }],
      [4, { sourceDrive: 'wbp_cons_2024', sourceVersion: 1 }],
    ] as const) {
      const html = await pageHtml(SA1, { version, origin: source });
      expect(html).toContain(`This version comes from version 1 of ${source.sourceDrive}.`);
      expect(html).not.toContain('It does not contain the changes');
      expect(html).not.toContain('/compare?');
    }
    // A version from the command.
    expect(await pageHtml(SA1, { version: 4 })).not.toContain('This version comes from');
  });

  it('TC-R1-108-118 (page) the 3 files and the note of git are there in each state', async () => {
    for (const staff of [SA1, PA1]) {
      for (const state of EACH_STATE) {
        const html = await pageHtml(staff, { state });
        for (const [name, file] of [
          ['config', 'v2.json'],
          ['candidates', 'v2.candidates.json'],
          ['open-points', 'open-points.json'],
        ] as const) {
          const link = html
            .match(/<a [^>]*>.*?<\/a>/g)
            ?.find((a) => a.includes(`href="/drives/${CODE}/versions/2/files/${name}"`));
          expect(link, state).toContain(`Download ${file}`);
        }
        expect(html, state).toContain(
          'The technical team adds these files to git after the publish. The publish does not wait for it.',
        );
        // The page never says that a file is in git.
        expect(html, state).not.toMatch(/(is|are) in git/);
      }
    }
  });

  it('TC-R1-108-85 (page) the shared open points and the format command', async () => {
    const html = await pageHtml(SA1, {});
    expect(html).toContain(
      'open-points.json is for all drives. Do not replace newer points in git with it.',
    );
    expect(html).toContain('A version with no open points does not have this file.');
    expect(html).toContain(
      '<code>pnpm exec prettier --write drives/kp_cons_2024/v2.json drives/open-points.json</code>',
    );

    // A version with no test set has only the configuration.
    const missing = await pageHtml(SA1, {
      testCandidates: { status: 'missing', total: 0, passed: 0, failed: 0, results: [] },
    });
    expect(missing).toContain('/files/config"');
    expect(missing).not.toContain('/files/candidates');
    expect(missing).not.toContain('open-points');
    expect(missing).toContain(
      '<code>pnpm exec prettier --write drives/kp_cons_2024/v2.json</code>',
    );
  });
});

// The action and the token of each form of the HTML, in the order of the page.
function formsOf(html: string): [string, string][] {
  return Array.from(html.matchAll(/<form[^>]*>(.*?)<\/form>/g), (form) => {
    const body = form[1] ?? '';
    const action = /name="action" value="([^"]*)"/.exec(body)?.[1] ?? '';
    const token = /name="token" value="([^"]*)"/.exec(body)?.[1] ?? '';
    return [action, token];
  });
}

// The action and its token: the HMAC of the drive, the version and the action (TC-R1-29-91).
const own = (action: string): [string, string] => [
  action,
  createHmac('sha256', SESSION).update(`drive-act:${CODE}:2:${action}`).digest('base64url'),
];

describe('the form token of each action form', () => {
  it('TC-R1-29-92 (pages) each action form carries the token of its own action', async () => {
    const versionForms = async (staff: MeView, view: VersionView) => {
      signedIn(staff);
      vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: view });
      return formsOf(
        renderToStaticMarkup(await versionPage.default({ params, searchParams: searchOf() })),
      );
    };
    expect(await versionForms(SA1, { ...VIEW, state: 'recorded', preparedBy: null })).toEqual([
      own('prepare'),
    ]);
    expect(await versionForms(SA2, VIEW)).toEqual([own('approve'), own('refuse')]);
    // R1-56: the version page of SA1 in approved has the withdraw form after the publish control.
    expect(await versionForms(SA1, { ...VIEW, state: 'approved' })).toEqual([own('withdraw')]);

    signedIn(SA1);
    vi.mocked(getVersion).mockResolvedValue({
      status: 'ok',
      value: { ...VIEW, state: 'approved' },
    });
    expect(formsOf(renderToStaticMarkup(await publishPage.default({ params })))).toEqual([
      own('publish'),
    ]);

    signedIn(PA1);
    expect(
      formsOf(
        renderToStaticMarkup(await recheckPage.default({ params, searchParams: searchOf() })),
      ),
    ).toEqual([own('recheck-approve'), own('recheck-refuse')]);
  });
});

describe('the withdraw of an approved version (R1-56)', () => {
  const WITHDRAWN: VersionView = {
    ...VIEW,
    state: 'withdrawn',
    decidedBy: { id: 'sa2', name: 'TAPAS GHOSH' },
    decidedAt: '2026-12-15T10:00:00+05:30',
    withdrawnBy: { id: 'sa3', name: 'সৌরভ পাল' },
    withdrawnAt: '2026-12-16T10:15:00+05:30',
    withdrawalReason: 'বিজ্ঞাপন বাতিল',
  };
  const APPROVED: VersionView = {
    ...VIEW,
    state: 'approved',
    decidedBy: { id: 'sa2', name: 'TAPAS GHOSH' },
    decidedAt: '2026-12-15T10:00:00+05:30',
  };
  const STATES: VersionView[] = [APPROVED, VIEW, { ...VIEW, state: 'awaiting_recheck' }, WITHDRAWN];

  async function pageHtml(staff: MeView, view: VersionView, notice?: string): Promise<string> {
    signedIn(staff);
    vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: view });
    return renderToStaticMarkup(
      await versionPage.default({ params, searchParams: searchOf(notice) }),
    );
  }

  it('TC-R1-161-38 (page) the list of the parts has each card of the page, in each state', async () => {
    const seen = new Set<string>();
    for (const staff of [SA1, SA2, PA1]) {
      for (const view of [
        ...STATES,
        {
          ...VIEW,
          recheck: {
            state: 'approved',
            madeAt: '2026-12-08T04:30:00.000Z',
            checked: 6,
            notEligible: 0,
            feeChanged: 4,
            otherVersion: 0,
            total: 6,
            cancelled: 0,
            undecided: 0,
            late: 0,
          },
        },
      ]) {
        const html = await pageHtml(staff, view);
        const list =
          /<nav[^>]*aria-label="Parts of this page"[^>]*>(.*?)<\/nav>/.exec(html)?.[1] ?? '';
        const links = Array.from(list.matchAll(/href="#([^"]+)"/g), (m) => m[1] ?? '');
        const cards = Array.from(
          html.matchAll(/<section class="rb-console-detail[^"]*" id="([^"]+)"/g),
          (m) => m[1] ?? '',
        );
        expect(links, view.state).toEqual(cards);
        for (const id of cards) seen.add(id);
      }
    }
    expect([...seen].sort()).toEqual(
      ['actions', 'candidates', 'details', 'files', 'recheck', 'seat-matrix', 'withdraw'].sort(),
    );
  });

  // The HTML of the form whose hidden action is `action`, or undefined.
  function formHtml(html: string, action: string): string | undefined {
    return Array.from(html.matchAll(/<form[^>]*>.*?<\/form>/g), (match) => match[0]).find((form) =>
      form.includes(`name="action" value="${action}"`),
    );
  }

  it('TC-R1-56-16 the withdraw form only for config.publish and only in approved; the rows of a withdrawn version (Review Focus line 4)', async () => {
    // SA1 and approved: exactly 1 withdraw form, after the publish control.
    const approved = await pageHtml(SA1, APPROVED);
    expect(formsOf(approved)).toEqual([own('withdraw')]);
    const form = formHtml(approved, 'withdraw') ?? '';
    const formTag = /^<form[^>]*>/.exec(form)?.[0] ?? '';
    expect(formTag).toContain('method="post"');
    expect(formTag).toContain('action="/drives/kp_cons_2024/versions/2/act"');
    const textarea = /<textarea[^>]*>/.exec(form)?.[0] ?? '';
    expect(textarea).toContain('id="withdraw-reason"');
    expect(textarea).toContain('name="reason"');
    expect(textarea).toContain('required=""');
    expect(textarea).not.toContain('aria-invalid');
    expect(form).toMatch(/<label class="rb-label" for="withdraw-reason">Reason for the withdrawal/);
    expect(form).toContain('The version will not be published. You can prepare it again later.');
    const hintId = /<p[^>]*id="([^"]*)"[^>]*>The version will not be published/.exec(form)?.[1];
    expect(hintId).toBeDefined();
    expect(textarea).toContain(`aria-describedby="${hintId ?? ''}"`);
    expect(form).toMatch(
      /<button type="submit" class="rb-btn rb-btn-danger"[^>]*>Withdraw this version<\/button>/,
    );
    expect(approved).toContain('<h2 id="withdraw-heading">Withdraw this version</h2>');
    const publishLink = approved.indexOf('href="/drives/kp_cons_2024/versions/2/publish"');
    expect(publishLink).toBeGreaterThan(-1);
    expect(approved.indexOf(form)).toBeGreaterThan(publishLink);
    // An approved version has none of the 3 rows of a withdraw.
    const approvedRows = detailsOf(approved);
    for (const label of ['Withdrawn by', 'Withdrawn at', 'Reason for the withdrawal']) {
      expect(approvedRows).not.toHaveProperty(label);
    }

    // SA1 in each other state, and PA1 in each state: no withdraw form.
    for (const view of STATES.slice(1)) {
      expect(formHtml(await pageHtml(SA1, view), 'withdraw'), view.state).toBeUndefined();
    }
    for (const view of STATES) {
      expect(formHtml(await pageHtml(PA1, view), 'withdraw'), view.state).toBeUndefined();
    }
    // A withdrawn version can be prepared again (D13).
    expect(formsOf(await pageHtml(SA1, WITHDRAWN))).toEqual([own('prepare')]);

    // A withdrawn version: the state word, who, when and the reason (Bengali in lang="bn").
    const withdrawn = await pageHtml(PA1, WITHDRAWN);
    const rows = detailsOf(withdrawn);
    expect(rows.State).toBe('Withdrawn');
    expect(rows['Withdrawn by']).toBe('সৌরভ পাল');
    expect(rows['Withdrawn at']).toBe('16 December 2026, 10:15:00 am IST');
    expect(rows['Reason for the withdrawal']).toBe('বিজ্ঞাপন বাতিল');
    expect(withdrawn).toMatch(/<dd><span lang="bn">বিজ্ঞাপন বাতিল<\/span><\/dd>/);
    // The 3 rows come after the state row.
    const labels = Object.keys(rows);
    expect(labels.slice(0, 4)).toEqual([
      'State',
      'Withdrawn by',
      'Withdrawn at',
      'Reason for the withdrawal',
    ]);

    // The notice of a missing reason (no JavaScript): the error at the withdraw field.
    const missing = await pageHtml(SA1, APPROVED, 'withdrawal_reason_required');
    expect(missing).toContain('There is a problem');
    expect(missing).toMatch(
      /<a href="#withdraw-reason"[^>]*>Enter the reason for the withdrawal<\/a>/,
    );
    const missingField = /<textarea[^>]*>/.exec(formHtml(missing, 'withdraw') ?? '')?.[0] ?? '';
    expect(missingField).toContain('aria-invalid="true"');
    expect(missingField).toMatch(/aria-describedby="[^"]*withdraw-reason-error[^"]*"/);
    expect(missing).not.toContain('role="status"');
    signedIn(SA1);
    vi.mocked(getVersion).mockResolvedValue({ status: 'ok', value: APPROVED });
    expect(await versionTitle('withdrawal_reason_required')).toBe(`Error: ${VERSION_TITLE}`);
    // A too long reason on an approved page belongs to the withdraw form.
    const long = await pageHtml(SA1, APPROVED, 'reason_too_long');
    expect(long).toMatch(
      /<a href="#withdraw-reason"[^>]*>The reason must be 1000 characters or fewer<\/a>/,
    );
    expect(await versionTitle('reason_too_long')).toBe(`Error: ${VERSION_TITLE}`);
    // PA1 has no withdraw form: no "Error: " and no error.
    signedIn(PA1);
    expect(await versionTitle('withdrawal_reason_required')).toBe(VERSION_TITLE);
    expect(await pageHtml(PA1, APPROVED, 'withdrawal_reason_required')).not.toContain(
      'There is a problem',
    );

    // The notice after the withdraw.
    const done = await pageHtml(SA1, WITHDRAWN, 'withdrawn');
    expect(done).toMatch(/role="status"[^>]*>.*The version is withdrawn\./);
  });
});
