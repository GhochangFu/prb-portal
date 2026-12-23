// The list of the staff accounts (R1-106 Task 3), rendered on the server with no browser: the
// table, the filter form, the search box after the hydration, and the page with the answer of the
// admin group replaced.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as React from 'react';
import type * as AdminApi from '../lib/admin-api.server.js';
import { staffRows, type StaffAccountView } from '../lib/staff-view.js';

// true: the state after the hydration (a render on the server always has the state before it).
const browser = vi.hoisted(() => ({ hydrated: false }));
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof React>();
  const useSyncExternalStore: typeof real.useSyncExternalStore = (subscribe, get, getServer) =>
    real.useSyncExternalStore(subscribe, get, browser.hydrated ? get : getServer);
  return { ...real, useSyncExternalStore };
});
vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  getStaffList: vi.fn(),
}));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve({ get: () => null }),
  cookies: () => Promise.resolve({ get: (name: string) => ({ name, value: 'A'.repeat(43) }) }),
}));
vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect ${path}`);
  },
  forbidden: () => {
    throw new Error('forbidden');
  },
  notFound: () => {
    throw new Error('notFound');
  },
}));

const { getStaffList } = await import('../lib/admin-api.server.js');
const { StaffFilterForm } = await import('../components/staff/StaffFilterForm.js');
const { StaffList } = await import('../components/staff/StaffList.js');
const staffPage = await import('../app/staff/page.js');

const NOW = Date.parse('2026-12-08T07:00:00.000Z');
const TWO_NEEDED = 'A publish of a drive needs 2 super admins';
const TITLE = 'Staff accounts – WBPRB Admin Console';

function account(n: number, values: Partial<StaffAccountView>): StaffAccountView {
  return {
    id: `0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b0${String(n)}`,
    email: 'x@prb.example.test',
    name: 'X',
    role: 'super_admin',
    status: 'active',
    totpEnabled: true,
    passwordMustChange: false,
    firstPasswordExpiresAt: null,
    permissions: [],
    ...values,
  };
}

const SA1 = account(1, { email: 'sa1@prb.example.test', name: 'RINA DAS' });
const SA2 = account(2, { email: 'sa2@prb.example.test', name: 'TAPAS GHOSH' });
const SA3 = account(3, { email: 'sa3@prb.example.test', name: 'সৌরভ পাল' });
const PA2 = account(4, {
  email: 'pa2@prb.example.test',
  name: 'MOUSUMI SEN',
  role: 'prb_admin',
  totpEnabled: false,
  passwordMustChange: true,
  firstPasswordExpiresAt: '2026-12-11T07:00:00.000Z',
});
const GRANT_ID = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const PU1 = account(5, {
  email: 'pu1@prb.example.test',
  name: 'MITA ROY',
  role: 'prb_user',
  status: 'disabled',
  permissions: [
    {
      grantId: GRANT_ID,
      code: 'helpdesk.search',
      driveCode: 'kpsi26',
      boardCode: null,
      venueCode: null,
    },
  ],
});
const ENDED = account(6, {
  email: 'pa3@prb.example.test',
  name: 'ANITA ROY',
  role: 'prb_admin',
  passwordMustChange: true,
  firstPasswordExpiresAt: new Date(NOW - 1).toISOString(),
});
// The same e-mail address as PU1, which is disabled.
const PU1_NEW = account(7, { email: PU1.email, name: 'MITA ROY', role: 'prb_user' });
const ALL = [SA1, SA3, PA2, PU1, ENDED, PU1_NEW];

/** The markup of the row of the account in the table. */
function rowOf(html: string, id: string): string {
  const row = html.split('<tr').find((part) => part.includes(`href="/staff/${id}"`));
  if (row === undefined) throw new Error('no row');
  return row;
}

function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
}

afterEach(() => {
  browser.hydrated = false;
});

describe('the table of the staff accounts', () => {
  it('TC-R1-106-08 each account shows its values in words and a link, and no grant and no ID', () => {
    const html = renderToStaticMarkup(<StaffList rows={staffRows(ALL, NOW)} total={ALL.length} />);
    const words: [StaffAccountView, string[]][] = [
      [SA1, ['Super admin', 'Active', 'On', 'Changed']],
      [SA3, ['Super admin', 'Active', 'On', 'Changed']],
      [PA2, ['PRB admin', 'Active', 'Off', 'First password not changed yet']],
      [PU1, ['PRB user', 'Disabled', 'On', 'Changed']],
      [ENDED, ['PRB admin', 'Active', 'On', 'The first password ended at']],
      [PU1_NEW, ['PRB user', 'Active', 'On', 'Changed']],
    ];
    expect(html.match(/href="\/staff\/[^"]+"/g)).toHaveLength(ALL.length);
    for (const [staff, values] of words) {
      const row = rowOf(html, staff.id);
      // The name link has exactly the name as its text.
      expect(row).toContain(`>${staff.name}</a>`);
      expect(row).toContain(staff.email);
      for (const value of values) expect(textOf(row), staff.name).toContain(value);
    }
    expect(rowOf(html, SA3.id)).toContain('lang="bn"');
    expect(rowOf(html, SA1.id)).not.toContain('lang=');
    expect(html).not.toContain(GRANT_ID);
    expect(html).not.toContain('helpdesk.search');
    const noLinks = html.replace(/href="[^"]*"/g, '');
    for (const { id } of ALL) expect(noLinks).not.toContain(id);
  });

  it('TC-R1-106-08 (search box) the server HTML has no search box; the hydrated list has it', () => {
    const list = <StaffList rows={staffRows(ALL.slice(0, 2), NOW)} total={ALL.length} />;
    const server = renderToStaticMarkup(list);
    expect(server).not.toContain('<input');
    expect(server).not.toContain('role="status"');

    browser.hydrated = true;
    const html = renderToStaticMarkup(list);
    const [input] = /<input[^>]*>/.exec(html) ?? [''];
    expect(input).toContain('type="search"');
    expect(input).toContain('autoComplete="off"');
    // A typed name never goes into a URL (plan P8).
    expect(input).not.toContain('name=');
    expect(html).not.toContain('<form');
    const [, id] = /id="([^"]+)"/.exec(input) ?? [];
    expect(html).toMatch(
      new RegExp(`<label[^>]*for="${String(id)}"[^>]*>Search by name or e-mail`),
    );
    expect(html).toMatch(/role="status"[^>]*>2 of 6 accounts shown\./);
    expect(html).toContain(`href="/staff/${SA1.id}"`);
  });
});

describe('the filter of the list', () => {
  it('TC-R1-106-09 (form) the form keeps the selected values and has a link that clears them', () => {
    const html = renderToStaticMarkup(<StaffFilterForm role="prb_user" state="disabled" />);
    expect(html).toMatch(/<form[^>]*method="get"/);
    expect(html).toMatch(/<form[^>]*action="\/staff"/);
    expect(html).toMatch(/<select[^>]*name="role"/);
    expect(html).toMatch(/<select[^>]*name="state"/);
    expect(html.match(/<option[^>]*selected=""[^>]*>[^<]*/g)).toEqual([
      '<option value="prb_user" selected="">PRB user',
      '<option value="disabled" selected="">Disabled',
    ]);
    expect(html.match(/<option/g)).toHaveLength(8);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*>Apply the filters/);
    expect(html).toMatch(/<a[^>]*href="\/staff"[^>]*>Clear the filters/);

    const none = renderToStaticMarkup(<StaffFilterForm role={null} state={null} />);
    expect(none.match(/<option[^>]*selected=""[^>]*>[^<]*/g)).toEqual([
      '<option value="" selected="">Any role',
      '<option value="" selected="">Any state',
    ]);
  });

  it('TC-R1-106-09 (empty) no row after the filter gives a text and the link, and no table', () => {
    browser.hydrated = true;
    const html = renderToStaticMarkup(<StaffList rows={[]} total={6} />);
    expect(html).toContain('No account has this role and state.');
    expect(html).toMatch(/<a[^>]*href="\/staff"[^>]*>Clear the filters/);
    expect(html).not.toContain('<table');
    expect(html).not.toContain('<input');
  });
});

describe('the page of the list', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    vi.mocked(getStaffList).mockResolvedValue({ status: 'ok', value: ALL });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(getStaffList).mockReset();
  });

  type Query = Record<string, string | string[]>;
  async function page(query: Query = {}): Promise<string> {
    return renderToStaticMarkup(await staffPage.default({ searchParams: Promise.resolve(query) }));
  }
  async function title(query: Query = {}): Promise<unknown> {
    return (await staffPage.generateMetadata({ searchParams: Promise.resolve(query) })).title;
  }

  it('TC-R1-106-09 (page) the page shows the rows of the filter after 1 read', async () => {
    const all = await page();
    expect(getStaffList).toHaveBeenCalledTimes(1);
    expect(all).toMatch(/<h1[^>]*>Staff accounts</);
    expect(all).toMatch(/<a[^>]*href="\/staff\/new"[^>]*>New account/);
    for (const { id } of ALL) expect(all).toContain(`href="/staff/${id}"`);

    const html = await page({ role: 'prb_user', state: 'disabled' });
    expect(html.match(/href="\/staff\/0b[^"]+"/g)).toEqual([`href="/staff/${PU1.id}"`]);
    expect(html.match(/selected=""/g)).toHaveLength(2);
    expect(await page({ role: 'vle_operator' })).toContain('No account has this role and state.');
    expect(await title()).toBe(TITLE);
  });

  it('TC-R1-106-10 (page) a bad query shows the error and the form, and makes no read', async () => {
    const bad: Query[] = [{ role: 'boss' }, { role: ['prb_user', 'prb_admin'] }, { x: '1' }];
    for (const query of bad) {
      const html = await page(query);
      expect(html).toContain('The filter is not valid. Select a role or a state and try again.');
      expect(html).toContain('href="#role"');
      expect(html).toMatch(/<select[^>]*id="role"/);
      expect(html).not.toContain('<table');
      expect(html).not.toContain('boss');
      expect(await title(query)).toBe(`Error: ${TITLE}`);
    }
    expect(getStaffList).not.toHaveBeenCalled();
  });

  it('TC-R1-106-12 (page) the warning shows when fewer than 2 super admins can sign in', async () => {
    const end = (ms: number): StaffAccountView => ({
      ...SA2,
      firstPasswordExpiresAt: new Date(ms).toISOString(),
    });
    const cases: [string, StaffAccountView[], boolean, Query?][] = [
      ['a', [SA1], true],
      ['b', [SA1, SA2], false],
      ['c', [SA1, { ...SA2, status: 'disabled' }], true],
      ['d', [SA1, end(NOW - 1)], true],
      ['e', [SA1, end(NOW)], true],
      ['f', [SA1, end(NOW + 1)], false],
      ['g', [SA1, { ...SA2, totpEnabled: false }], false],
      // The count uses the full list, not the rows of the filter.
      ['h', [SA1, SA2, PU1], false, { role: 'prb_user' }],
      ['a with a filter', [SA1, PU1], true, { role: 'prb_user' }],
    ];
    for (const [label, accounts, warning, query] of cases) {
      vi.mocked(getStaffList).mockResolvedValue({ status: 'ok', value: accounts });
      expect((await page(query)).includes(TWO_NEEDED), label).toBe(warning);
    }
  });

  it('TC-R1-106-34 (page) an answer that is not 200 shows no list', async () => {
    const answers = [
      ['unauthorized', 'redirect /sign-in/ended?returnTo=%2Fstaff'],
      ['forbidden', 'forbidden'],
      ['unavailable', 'admin_api_unavailable'],
    ] as const;
    for (const [status, message] of answers) {
      vi.mocked(getStaffList).mockResolvedValue({ status });
      await expect(page(), status).rejects.toThrow(message);
    }
  });
});
