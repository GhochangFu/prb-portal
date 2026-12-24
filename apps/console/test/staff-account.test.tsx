// 1 staff account and its confirmation pages (R1-106 Task 4), rendered on the server with no
// browser: the details, the actions, the permissions, the form of each action, the notices, and the
// 2 pages with the answers of the admin group replaced.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import { GrantCodeForm } from '../components/staff/GrantCodeForm.js';
import { StaffActionForm } from '../components/staff/StaffActionForm.js';
import { StaffDetail } from '../components/staff/StaffDetail.js';
import { StaffNotice } from '../components/staff/StaffNotice.js';
import { staffTokenOf } from '../lib/form-token.server.js';
import { encodeStaff } from '../lib/staff-context.js';
import { STAFF_TEXT } from '../lib/staff-text.js';
import {
  STAFF_ACTIONS,
  STAFF_FORM_ERRORS,
  STAFF_NOTICES,
  STAFF_REFUSALS,
  scopeFields,
  staffActions,
  type StaffAction,
  type StaffDetailAnswer,
  type StaffFormError,
  type StaffGrantView,
} from '../lib/staff-view.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  getStaffAccount: vi.fn(),
  getDashboardDrives: vi.fn(),
}));

const requestHeaders = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve({ get: (name: string) => requestHeaders.get(name) ?? null }),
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

const { getDashboardDrives, getStaffAccount } = await import('../lib/admin-api.server.js');
const accountPage = await import('../app/staff/[id]/page.js');
const actionPage = await import('../app/staff/[id]/[action]/page.js');
const accountNotFound = await import('../app/staff/[id]/not-found.js');

const SESSION = 'A'.repeat(43);
const NOW = Date.parse('2026-12-08T07:00:00.000Z');
const SA1 = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const ID = '1c7a7d2f-8e1d-4b54-8e66-1b5d9f3a2c22';
const G1 = '9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const DRIVES = ['kpc26', 'kpsi26', 'wbpc26'];
const OWN = 'Another super admin must make a change to it';

const PU1: StaffDetailAnswer = {
  id: ID,
  email: 'mita.roy@prb.example.test',
  name: 'MITA ROY',
  role: 'prb_user',
  status: 'active',
  totpEnabled: true,
  passwordMustChange: false,
  firstPasswordExpiresAt: null,
  permissions: [],
  loginLock: { lockedSeconds: 600, failures: 5 },
  openContactRequests: 0,
};

function grant(
  end: number,
  code: string,
  scope: Partial<Omit<StaffGrantView, 'grantId' | 'code'>> = {},
): StaffGrantView {
  return {
    grantId: `${G1.slice(0, -1)}${String(end)}`,
    code,
    driveCode: null,
    boardCode: null,
    venueCode: null,
    ...scope,
  };
}

const HELPDESK = grant(1, 'helpdesk.search', { driveCode: 'kpsi26' });
const GRANTS = [
  HELPDESK,
  grant(2, 'verification.work', { driveCode: 'kpc26', boardCode: 'B1' }),
  grant(3, 'interview.marks', { driveCode: 'kpc26', venueCode: 'V1' }),
  grant(4, 'duplicate.check'),
];

// The texts of the elements that match the pattern (the tags inside are removed).
function texts(html: string, pattern: RegExp): string[] {
  return Array.from(html.matchAll(pattern), (match) => (match[1] ?? '').replace(/<[^>]*>/g, ''));
}

function count(html: string, text: string): number {
  return html.split(text).length - 1;
}

function detailOf(account: StaffDetailAnswer, meId = SA1): string {
  const offers = staffActions(account, { meId, otherUsableSuperAdmins: 1, nowMs: NOW });
  return renderToStaticMarkup(<StaffDetail account={account} offers={offers} nowMs={NOW} />);
}

function formOf(
  action: StaffAction,
  options: { errors?: StaffFormError[]; code?: string; drives?: string[] } = {},
): string {
  const code = options.code ?? 'verification.work';
  return renderToStaticMarkup(
    <StaffActionForm
      url={`/staff/${ID}/${action}/act`}
      token="T"
      action={action}
      account={PU1}
      errors={options.errors ?? []}
      {...(action === 'revoke' ? { grant: HELPDESK } : {})}
      {...(action === 'grant'
        ? { code, fields: scopeFields(code) ?? undefined, drives: options.drives ?? DRIVES }
        : {})}
    />,
  );
}

const hrefOf = (action: StaffAction): string => `href="/staff/${ID}/${action}"`;

describe('the page of 1 staff account', () => {
  it('TC-R1-106-13 (page) the details, the lock in words and 1 link for each action', () => {
    const html = detailOf(PU1);
    for (const action of ['disable', 'role', 'totp-reset', 'login-unlock', 'grant'] as const) {
      expect(html, action).toContain(hrefOf(action));
    }
    expect(html).not.toContain(hrefOf('enable'));
    expect(texts(html, /<dt>(.*?)<\/dt>/g)).toEqual([
      'Name',
      'E-mail',
      'Role',
      'State',
      'Second factor',
      'First password',
      'Login lock',
    ]);
    expect(texts(html, /<dd>(.*?)<\/dd>/g)).toEqual([
      'MITA ROY',
      PU1.email,
      'PRB user',
      'Active',
      'On',
      'Changed',
      'Login locked for 10 minutes. 5 failed tries.',
    ]);
    expect(html).toContain('This account has no permissions.');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('<button');
    expect(detailOf({ ...PU1, name: 'সৌরভ পাল' })).toContain('<span lang="bn">সৌরভ পাল</span>');
  });

  it('TC-R1-106-14 (page) the own account has no action and says why 1 time', () => {
    for (const meId of [ID, ID.toUpperCase()]) {
      const html = detailOf({ ...PU1, permissions: GRANTS }, meId);
      expect(html).not.toContain(`href="/staff/${ID}/`);
      expect(count(html, OWN)).toBe(1);
    }
  });

  it('TC-R1-106-15 (page) the last super admin: the reason shows 1 time', () => {
    const account = { ...PU1, role: 'super_admin' };
    const offers = staffActions(account, { meId: SA1, otherUsableSuperAdmins: 0, nowMs: NOW });
    const html = renderToStaticMarkup(
      <StaffDetail account={account} offers={offers} nowMs={NOW} />,
    );
    expect(count(html, STAFF_TEXT.why.last_super_admin)).toBe(1);
    expect(html).not.toContain(hrefOf('disable'));
    expect(html).not.toContain(hrefOf('role'));
  });

  it('TC-R1-106-16 (page) a role change with a permission is not offered; the select has the 3 other roles', () => {
    const html = detailOf({ ...PU1, permissions: [HELPDESK] });
    expect(html).toContain('Remove the permissions first');
    expect(html).not.toContain(hrefOf('role'));
    const values = Array.from(formOf('role').matchAll(/<option value="([^"]*)"/g), (m) => m[1]);
    expect(values).toEqual(['', 'super_admin', 'prb_admin', 'vle_operator']);
  });

  it('TC-R1-106-17 (page) an action with nothing to change shows its reason and no link', () => {
    const cases: [Partial<StaffDetailAnswer>, StaffAction, string][] = [
      [{ totpEnabled: false }, 'totp-reset', 'no second factor to reset'],
      [{ loginLock: { lockedSeconds: 0, failures: 0 } }, 'login-unlock', 'no login lock'],
      [{ role: 'prb_admin' }, 'grant', 'gets no permissions of its own'],
    ];
    for (const [values, action, text] of cases) {
      const html = detailOf({ ...PU1, ...values });
      expect(html, action).toContain(text);
      expect(html, action).not.toContain(hrefOf(action));
    }
    const disabled = detailOf({ ...PU1, status: 'disabled' });
    expect(disabled).toContain(hrefOf('enable'));
    expect(disabled).not.toContain(hrefOf('disable'));
  });

  it('TC-R1-106-18 each permission has its text, its scope and a link with a name of its own', () => {
    const html = detailOf({ ...PU1, permissions: GRANTS });
    const body = /<tbody[^>]*>(.*)<\/tbody>/s.exec(html)?.[1] ?? '';
    const rows = body.split('</tr>').filter((row) => row !== '');
    const cells = rows.map((row) => texts(row, /<td[^>]*>(.*?)<\/td>/g));
    expect(cells.map((row) => row.slice(0, 2))).toEqual([
      ['Search for a candidate (helpdesk)', 'Drive kpsi26'],
      ['Verify applications', 'Drive kpc26, board B1'],
      ['Enter interview marks', 'Drive kpc26, venue V1'],
      ['Work the duplicate-check queue', 'All drives'],
    ]);
    expect(cells.map((row) => row[2])).toEqual(
      cells.map(([text, scope]) => `Remove ${String(text)} (${String(scope)})`),
    );
    for (const { grantId } of GRANTS) {
      expect(html).toContain(`href="/staff/${ID}/revoke?grant=${grantId}"`);
    }
    expect(html).not.toContain('This account has no permissions.');
  });
});

describe('the forms of the confirmation pages', () => {
  it('TC-R1-106-06 the grant form has only the scope fields of the permission', () => {
    const cases: [string, string[]][] = [
      ['helpdesk.search', ['drive']],
      ['verification.work', ['drive', 'board', 'venue']],
      ['interview.marks', ['drive', 'venue']],
      ['duplicate.check', []],
    ];
    for (const [code, names] of cases) {
      const html = formOf('grant', { code });
      expect(
        ['drive', 'board', 'venue'].filter((name) => html.includes(`name="${name}"`)),
        code,
      ).toEqual(names);
      expect(html, code).toContain(`<input type="hidden" name="code" value="${code}"/>`);
      if (names.includes('drive')) {
        expect(texts(html, /<option value="[^"]+"[^>]*>(.*?)<\/option>/g), code).toEqual(DRIVES);
      }
      const none = formOf('grant', { code, drives: [] });
      expect(none.includes('No drive is ready'), code).toBe(names.includes('drive'));
      expect(none.includes('type="submit"'), code).toBe(!names.includes('drive'));
    }
    // The label has "(optional)" 1 time.
    expect(texts(formOf('grant'), /<label[^>]*>(.*?)<\/label>/g)).toEqual([
      'Drive*',
      'Board code (optional)',
      'Venue code (optional)',
      'Reason for this change*',
    ]);
  });

  it('TC-R1-106-19 each form names the person and the effect, and has a reason, 1 button and a cancel link', () => {
    const effects: Record<StaffAction, string> = {
      disable: 'All sessions of this account end now',
      enable: 'can sign in again',
      role: 'A change to VLE operator ends all sessions',
      'totp-reset': 'All sessions of this account end now',
      'login-unlock': 'are cleared',
      grant: 'gets this permission: Verify applications.',
      revoke: 'loses this permission: Search for a candidate (helpdesk) (Drive kpsi26).',
    };
    for (const action of STAFF_ACTIONS) {
      const html = formOf(action);
      expect(html, action).toContain(`MITA ROY (${PU1.email})`);
      expect(html, action).toContain(effects[action]);
      expect(html, action).toContain(`action="/staff/${ID}/${action}/act"`);
      expect(html, action).toMatch(/<form[^>]*method="post"/);
      expect(html, action).toMatch(/<form[^>]*noValidate/i);
      expect(html, action).toContain('<input type="hidden" name="token" value="T"/>');
      expect(html, action).toMatch(/<textarea[^>]*name="reason"/);
      expect(html, action).toContain(STAFF_TEXT.reasonHint);
      expect(texts(html, /<button type="submit"[^>]*>(.*?)<\/button>/g), action).toEqual([
        STAFF_TEXT.actions[action].button,
      ]);
      expect(html, action).toMatch(new RegExp(`<a[^>]*href="/staff/${ID}"[^>]*>Cancel</a>`));
    }
    expect(formOf('revoke')).toContain(
      `<input type="hidden" name="grant" value="${HELPDESK.grantId}"/>`,
    );
  });

  it('TC-R1-106-24 (page) each notice, refusal and form error shows its text', () => {
    for (const notice of STAFF_NOTICES) {
      const html = renderToStaticMarkup(<StaffNotice notice={notice} />);
      expect(html).toContain('role="status"');
      expect(html).toContain('rb-notice-success');
      expect(html).toContain(STAFF_TEXT.notices[notice]);
    }
    for (const refusal of STAFF_REFUSALS) {
      const html = renderToStaticMarkup(<StaffNotice refusal={refusal} />);
      expect(html).toContain('role="status"');
      expect(html).toContain('rb-notice-warning');
      expect(html).not.toContain('success');
      expect(html).toContain(STAFF_TEXT.refusals[refusal]);
    }
    for (const error of STAFF_FORM_ERRORS) {
      for (const action of ['grant', 'role', 'disable'] as const) {
        const html = formOf(action, { errors: [error] });
        const summary = /<div class="rb-errsum".*?<\/ul>/s.exec(html)?.[0] ?? '';
        expect(summary, error).toContain(STAFF_TEXT.formErrors[error]);
        // The link of the summary goes to a control of the form.
        const target = /href="#([^"]+)"/.exec(summary)?.[1] ?? '';
        expect(html, `${action} ${error}`).toMatch(
          new RegExp(`<(select|input|textarea)[^>]*id="${target}"`),
        );
      }
    }
    // The error shows also at its field, and an error with no field marks no other field.
    expect(formOf('role', { errors: ['role_invalid'] })).toContain('id="role-error"');
    expect(formOf('disable', { errors: ['reason_required'] })).toContain('id="reason-error"');
    expect(formOf('disable', { errors: ['role_invalid'] })).not.toContain('aria-invalid');
  });

  it('TC-R1-106-19 (select) the first page of a grant is a GET form with the permissions', () => {
    const html = renderToStaticMarkup(
      <GrantCodeForm id={ID} codes={['helpdesk.search', 'duplicate.check']} />,
    );
    expect(html).toMatch(/<form[^>]*method="get"/);
    expect(html).toMatch(new RegExp(`<form[^>]*action="/staff/${ID}/grant"`));
    expect(html).toContain('name="code"');
    expect(texts(html, /<option[^>]*>(.*?)<\/option>/g)).toEqual([
      'Select a permission',
      'Search for a candidate (helpdesk)',
      'Work the duplicate-check queue',
    ]);
    expect(texts(html, /<button[^>]*>(.*?)<\/button>/g)).toEqual(['Continue']);
  });
});

type Query = Record<string, string | string[]>;

function signedIn(id: string, passwordMustChange = false): void {
  const me = { id, email: 'a@prb.example.test', name: 'RINA DAS', role: 'super_admin' };
  requestHeaders.set('x-prb-staff', encodeStaff({ ...me, passwordMustChange, permissions: [] }));
}

async function account(query: Query = {}, id = ID): Promise<string> {
  const params = Promise.resolve({ id });
  return renderToStaticMarkup(
    await accountPage.default({ params, searchParams: Promise.resolve(query) }),
  );
}

function propsOf(action: string, query: Query, id: string) {
  return { params: Promise.resolve({ id, action }), searchParams: Promise.resolve(query) };
}

async function confirmation(action: string, query: Query = {}, id = ID): Promise<string> {
  return renderToStaticMarkup(await actionPage.default(propsOf(action, query, id)));
}

async function titleOf(action: string, query: Query = {}): Promise<unknown> {
  return (await actionPage.generateMetadata(propsOf(action, query, ID))).title;
}

describe('the 2 pages of a staff account', () => {
  beforeEach(() => {
    signedIn(SA1);
    vi.mocked(getStaffAccount).mockResolvedValue({ status: 'ok', value: PU1 });
    vi.mocked(getDashboardDrives).mockResolvedValue({
      status: 'ok',
      value: { drives: DRIVES.map((driveCode) => ({ driveCode, calculatedAt: null })) },
    });
  });

  afterEach(() => {
    requestHeaders.clear();
    vi.mocked(getStaffAccount).mockReset();
    vi.mocked(getDashboardDrives).mockReset();
  });

  it('TC-R1-106-24 (query) the account page shows only a key of a closed list, given 1 time', async () => {
    expect(await account({ notice: 'disabled' })).toContain('The account is disabled.');
    expect(await account({ refusal: 'same-role' })).toContain('already has this role');
    // A refusal never shows with a success.
    const both = await account({ notice: 'disabled', refusal: 'same-role' });
    expect(count(both, 'role="status"')).toBe(1);
    expect(both).not.toContain('rb-notice-success');
    for (const query of [{ notice: 'x' }, { notice: ['disabled', 'disabled'] }, { refusal: 'x' }]) {
      expect(await account(query)).not.toContain('role="status"');
    }
    expect(await account()).toContain('href="/staff"');
  });

  it('TC-R1-106-14 (path) a path in upper case is the same account; a bad path makes no call', async () => {
    signedIn(ID);
    expect(await account({}, ID.toUpperCase())).toContain(OWN);
    expect(vi.mocked(getStaffAccount).mock.lastCall?.[2]).toBe(ID);
    vi.mocked(getStaffAccount).mockClear();
    await expect(account({}, 'x')).rejects.toThrow('notFound');
    await expect(confirmation('disable', {}, 'x')).rejects.toThrow('notFound');
    for (const action of ['delete', 'toString']) {
      await expect(confirmation(action)).rejects.toThrow('notFound');
      await expect(titleOf(action)).rejects.toThrow('notFound');
    }
    expect(getStaffAccount).not.toHaveBeenCalled();
  });

  it('TC-R1-106-15 (P4) a caller with a first password is not a second usable super admin', async () => {
    vi.mocked(getStaffAccount).mockResolvedValue({
      status: 'ok',
      value: { ...PU1, role: 'super_admin' },
    });
    expect(await account()).toContain(hrefOf('disable'));
    signedIn(SA1, true);
    expect(await account()).not.toContain(hrefOf('disable'));
  });

  it('TC-R1-106-19 (page) the form has the token of the action; an action that is not offered has no form', async () => {
    const html = await confirmation('disable');
    expect(texts(html, /<h1>(.*?)<\/h1>/g)).toEqual(['Disable the account']);
    expect(html).toContain(`value="${staffTokenOf(SESSION, ID, 'disable')}"`);

    const why = async (action: string, text: string): Promise<void> => {
      const page = await confirmation(action, { error: 'reason_required' });
      expect(page, action).toContain(text);
      expect(page, action).not.toContain('<form');
      expect(page, action).toContain(`href="/staff/${ID}"`);
      expect(String(await titleOf(action, { error: 'reason_required' }))).not.toContain('Error: ');
    };
    await why('enable', 'No change: the account is already enabled.');
    signedIn(ID);
    vi.mocked(getStaffAccount).mockResolvedValue({ status: 'ok', value: PU1 });
    await why('disable', OWN);
  });

  it('TC-R1-115-24 the page of the disable tells how many open contact change requests end', async () => {
    const show = (values: Partial<StaffDetailAnswer>): void => {
      vi.mocked(getStaffAccount).mockResolvedValue({ status: 'ok', value: { ...PU1, ...values } });
    };
    const cases: [number, string][] = [
      [0, 'This account has no open contact change requests.'],
      [1, '1 open contact change request of this account ends now.'],
      [3, '3 open contact change requests of this account end now.'],
    ];
    for (const [openContactRequests, sentence] of cases) {
      show({ openContactRequests });
      const html = await confirmation('disable');
      expect(texts(html, /<p>([^<]*contact change request[^<]*)<\/p>/g)).toEqual([sentence]);
      expect(html.indexOf(sentence)).toBeLessThan(html.indexOf('<button type="submit"'));
      expect(html).toContain(
        'cannot sign in after this. All sessions of this account end now. The permissions stay.',
      );
    }
    // The other pages do not end a request, and no second send of a disable does.
    show({ status: 'disabled', openContactRequests: 3 });
    const again = await confirmation('disable');
    expect(again).toContain('This account is already disabled.');
    expect(again).not.toContain('contact change request');
    expect(await confirmation('enable')).not.toContain('contact change request');
    show({ openContactRequests: 3 });
    for (const action of ['role', 'totp-reset']) {
      const html = await confirmation(action);
      expect(html, action).toContain('<form');
      expect(html, action).not.toContain('contact change request');
    }
  });

  it('TC-R1-106-19 (retry) a disable or a reset that is already there still has its form', async () => {
    // A 500 can come after the change is saved, before the sessions end: only a second send of the
    // form ends them (the admin group ends them again before its 409 no_change).
    const cases: [StaffAction, Partial<StaffDetailAnswer>, string][] = [
      ['disable', { status: 'disabled' }, 'This account is already disabled.'],
      ['totp-reset', { totpEnabled: false }, 'The second factor of this account is already off.'],
    ];
    for (const [action, values, already] of cases) {
      vi.mocked(getStaffAccount).mockResolvedValue({ status: 'ok', value: { ...PU1, ...values } });
      signedIn(SA1);
      const html = await confirmation(action, { error: 'reason_required' });
      expect(html, action).toContain(already);
      expect(html, action).toContain('send this form again');
      expect(html, action).toContain(`action="/staff/${ID}/${action}/act"`);
      expect(html, action).toContain(`value="${staffTokenOf(SESSION, ID, action)}"`);
      expect(html, action).toContain('Enter a reason');
      expect(await titleOf(action, { error: 'reason_required' })).toMatch(/^Error: /);
      signedIn(ID);
      const own = await confirmation(action);
      expect(own, action).toContain(OWN);
      expect(own, action).not.toContain('<form');
    }
    signedIn(SA1);
    vi.mocked(getStaffAccount).mockResolvedValue({ status: 'ok', value: PU1 });
    expect(await confirmation('disable')).not.toContain('send this form again');
  });

  it('TC-R1-106-19 (revoke) the grant must be a permission of the account', async () => {
    vi.mocked(getStaffAccount).mockResolvedValue({
      status: 'ok',
      value: { ...PU1, permissions: GRANTS },
    });
    const html = await confirmation('revoke', { grant: HELPDESK.grantId.toUpperCase() });
    expect(html).toContain(`value="${staffTokenOf(SESSION, ID, 'revoke', HELPDESK.grantId)}"`);
    const bad: Query[] = [{}, { grant: 'x' }, { grant: [HELPDESK.grantId, HELPDESK.grantId] }];
    for (const query of bad) {
      await expect(confirmation('revoke', query)).rejects.toThrow('notFound');
    }
    // A permission that another person removed: the account is there, the permission is not.
    const gone = await confirmation('revoke', { grant: `${G1.slice(0, -1)}9` });
    expect(gone).toContain('No change: the account does not have this permission now.');
    expect(gone).not.toContain('<form');
    signedIn(ID);
    const own = await confirmation('revoke', { grant: HELPDESK.grantId });
    expect(own).toContain(OWN);
    expect(own).not.toContain('<form');
  });

  it('TC-R1-106-06 (page) a grant asks for the permission first, then for its scope', async () => {
    const first = await confirmation('grant');
    expect(first).toContain('method="get"');
    expect(first).not.toContain('Select a permission from the list');
    expect(await titleOf('grant')).not.toContain('Error: ');
    const bad: Query[] = [
      { code: 'staff.manage' },
      { code: '' },
      { code: ['helpdesk.search', 'helpdesk.search'] },
      { error: 'permission_unknown' },
    ];
    for (const query of bad) {
      const html = await confirmation('grant', query);
      expect(html).toContain('method="get"');
      expect(html).toContain('Select a permission from the list');
      expect(String(await titleOf('grant', query))).toMatch(/^Error: /);
    }
    // The admin group refused the permission: the person selects another one.
    const refused = await confirmation('grant', {
      code: 'helpdesk.search',
      error: 'permission_not_allowed',
    });
    expect(refused).toContain('method="get"');
    expect(refused).toContain('This role cannot get this permission');
    expect(getDashboardDrives).not.toHaveBeenCalled();

    expect(await confirmation('grant', { code: 'duplicate.check' })).toContain('method="post"');
    expect(getDashboardDrives).not.toHaveBeenCalled();
    const query = { code: 'verification.work', error: ['drive_required', 'reason_required'] };
    const second = await confirmation('grant', query);
    expect(texts(second, /<option value="[^"]+"[^>]*>(.*?)<\/option>/g)).toEqual(DRIVES);
    expect(second).toContain('Enter a reason');
    expect(await titleOf('grant', query)).toMatch(/^Error: /);

    // No list of the drives is not "no drive is ready": the error page.
    vi.mocked(getDashboardDrives).mockResolvedValue({ status: 'unavailable' });
    await expect(confirmation('grant', { code: 'helpdesk.search' })).rejects.toThrow(
      'admin_api_unavailable',
    );
  });

  it('TC-R1-106-34 (pages) no permission gives 403, an ended session the sign-in, an unknown account 404', async () => {
    const cases = [
      ['forbidden', 'forbidden'],
      ['not_found', 'notFound'],
      ['unauthorized', `redirect /sign-in/ended?returnTo=${encodeURIComponent(`/staff/${ID}`)}`],
      ['unavailable', 'admin_api_unavailable'],
    ] as const;
    for (const [status, message] of cases) {
      vi.mocked(getStaffAccount).mockResolvedValue({ status });
      await expect(account()).rejects.toThrow(message);
      await expect(confirmation('disable')).rejects.toThrow(message);
    }
    expect(renderToStaticMarkup(accountNotFound.default())).toContain('Staff account not found');
  });
});
