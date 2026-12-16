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
  labels: { fields: {}, documents: {} },
  seatMatrix: null,
};

const RECHECK: RecheckView = {
  driveCode: CODE,
  fromVersion: 1,
  toVersion: 2,
  state: 'awaiting_approval',
  madeAt: '2026-12-08T10:00:00.000Z',
  checked: 0,
  notEligibleCount: 0,
  feeChangedCount: 0,
  otherVersionCount: 0,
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
