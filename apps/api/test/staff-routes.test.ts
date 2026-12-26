// Checks across the routes of the admin group M (R1-07): each route needs a login except a fixed
// public list (deny by default), and a secret (the TOTP secret, the recovery codes, the first
// password) is in exactly 1 answer and in no log line.
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi, type MockInstance } from 'vitest';
import { AuditViewService } from '../src/audit-view/audit-view.service.js';
import { DashboardService } from '../src/dashboard/dashboard.service.js';
import { DriveDraftService } from '../src/drive-draft/drive-draft.service.js';
import { DrivePublishService } from '../src/drive-publish/drive-publish.service.js';
import { OfficialPdfService } from '../src/official-pdf/official-pdf.service.js';
import { RecheckExportService } from '../src/drive-publish/recheck-export.service.js';
import { HelpdeskService } from '../src/helpdesk/helpdesk.service.js';
import { MasterDataChangeService } from '../src/master-data/master-data-change.service.js';
import { MasterDataService } from '../src/master-data/master-data.service.js';
import { StaffAdminService } from '../src/staff/admin/staff-admin.service.js';
import { StaffPasswordService } from '../src/staff/me/password.service.js';
import { StaffRouteCheck } from '../src/staff/route-check.js';
import { EnrolmentService } from '../src/staff/session/enrolment.service.js';
import { StaffLoginService } from '../src/staff/session/staff-login.service.js';
import { routesOf } from './helpers.js';
import { PD, PH, PV, PVD, PW, probeCalls, type ProbeName } from './staff-probes.js';
import {
  D1,
  ENROL,
  ENROL_VERIFY,
  ME,
  PENDING_SET_COOKIE,
  SECOND_FACTOR,
  SESSION,
  SESSION_SET_COOKIE,
  STAFF,
  code,
  expectError,
  expectNoSecret,
  newSecret,
  records,
  setCookiesOf,
  tokenIn,
  useStaffWorld,
  type ApiApp,
} from './staff-world.js';

const world = useStaffWorld();

// Each route of M with the probe routes, as routesOf gives it (sorted).
const ADMIN_ROUTES = [
  'DELETE /admin/v1/session',
  'DELETE /admin/v1/staff/:id/permissions/:grantId',
  'GET /admin/v1/audit/chains',
  'GET /admin/v1/audit/events',
  'GET /admin/v1/audit/events/:id',
  'GET /admin/v1/audit/export',
  'GET /admin/v1/candidate-locks/:candidateId',
  'GET /admin/v1/contact-requests',
  'GET /admin/v1/contact-requests/:id',
  'GET /admin/v1/contact-requests/candidates/:candidateId',
  'GET /admin/v1/dashboard/drives',
  'GET /admin/v1/dashboard/drives/:driveCode/statistics',
  'GET /admin/v1/drive-drafts',
  'GET /admin/v1/drive-drafts/:id',
  'GET /admin/v1/drive-drafts/:id/check',
  'GET /admin/v1/drive-drafts/:id/results',
  'GET /admin/v1/drive-drafts/:id/seat-matrix',
  'GET /admin/v1/drives',
  'GET /admin/v1/drives/:driveCode/compare',
  'GET /admin/v1/drives/:driveCode/holds',
  'GET /admin/v1/drives/:driveCode/holds/:id',
  'GET /admin/v1/drives/:driveCode/official-pdf',
  'GET /admin/v1/drives/:driveCode/official-pdf/:uploadId/link',
  'GET /admin/v1/drives/:driveCode/versions',
  'GET /admin/v1/drives/:driveCode/versions/:version',
  'GET /admin/v1/drives/:driveCode/versions/:version/files/:name',
  'GET /admin/v1/drives/:driveCode/versions/:version/recheck',
  'GET /admin/v1/drives/:driveCode/versions/:version/recheck/export',
  'GET /admin/v1/duplicates',
  'GET /admin/v1/duplicates/:id',
  'GET /admin/v1/helpdesk/candidates/:candidateId',
  'GET /admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link',
  'GET /admin/v1/master-data/:list',
  'GET /admin/v1/master-data/:list/:code',
  'GET /admin/v1/master-data/export',
  'GET /admin/v1/me',
  'GET /admin/v1/meta',
  'GET /admin/v1/probe/drives/:d/boards/:b/verification',
  'GET /admin/v1/probe/drives/:d/dashboard',
  'GET /admin/v1/probe/drives/:d/helpdesk',
  'GET /admin/v1/probe/drives/:d/verification',
  'GET /admin/v1/session',
  'GET /admin/v1/staff',
  'GET /admin/v1/staff/:id',
  'GET /health',
  'POST /admin/v1/candidate-locks/:candidateId/lock',
  'POST /admin/v1/candidate-locks/:candidateId/unlock',
  'POST /admin/v1/contact-requests',
  'POST /admin/v1/contact-requests/:id/cancel',
  'POST /admin/v1/contact-requests/find',
  'POST /admin/v1/drive-drafts',
  'POST /admin/v1/drive-drafts/:id/basic',
  'POST /admin/v1/drive-drafts/:id/discard',
  'POST /admin/v1/drive-drafts/:id/next-version',
  'POST /admin/v1/drive-drafts/:id/results/accept',
  'POST /admin/v1/drive-drafts/:id/seat-matrix',
  'POST /admin/v1/drive-drafts/:id/send',
  'POST /admin/v1/drive-drafts/:id/send/cancel',
  'POST /admin/v1/drives/:driveCode/holds/:id/decision',
  'POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/approve',
  'POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/confirm',
  'POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/remove',
  'POST /admin/v1/drives/:driveCode/official-pdf/uploads',
  'POST /admin/v1/drives/:driveCode/versions/:version/approve',
  'POST /admin/v1/drives/:driveCode/versions/:version/prepare',
  'POST /admin/v1/drives/:driveCode/versions/:version/publish',
  'POST /admin/v1/drives/:driveCode/versions/:version/recheck/approve',
  'POST /admin/v1/drives/:driveCode/versions/:version/recheck/refuse',
  'POST /admin/v1/drives/:driveCode/versions/:version/refuse',
  'POST /admin/v1/drives/:driveCode/versions/:version/withdraw',
  'POST /admin/v1/duplicates/:id/decision',
  'POST /admin/v1/duplicates/:id/unlink',
  'POST /admin/v1/helpdesk/search',
  'POST /admin/v1/master-data/:list',
  'POST /admin/v1/master-data/:list/:code/active',
  'POST /admin/v1/master-data/:list/:code/names',
  'POST /admin/v1/master-data/police-stations/:code/unit',
  'POST /admin/v1/messages/search',
  'POST /admin/v1/password-reset/complete',
  'POST /admin/v1/password-reset/otp',
  'POST /admin/v1/password-reset/verify',
  'POST /admin/v1/probe/write',
  'POST /admin/v1/session',
  'POST /admin/v1/session/enrol',
  'POST /admin/v1/session/enrol/verify',
  'POST /admin/v1/session/extend',
  'POST /admin/v1/session/second-factor',
  'POST /admin/v1/session/second-factor/renew',
  'POST /admin/v1/staff',
  'POST /admin/v1/staff/:id/disable',
  'POST /admin/v1/staff/:id/enable',
  'POST /admin/v1/staff/:id/login-unlock',
  'POST /admin/v1/staff/:id/permissions',
  'POST /admin/v1/staff/:id/totp-reset',
  'PUT /admin/v1/me/password',
  'PUT /admin/v1/staff/:id/role',
];

const PUBLIC_ROUTES = [
  'DELETE /admin/v1/session',
  'GET /admin/v1/meta',
  'GET /health',
  'POST /admin/v1/password-reset/complete',
  'POST /admin/v1/password-reset/otp',
  'POST /admin/v1/password-reset/verify',
  'POST /admin/v1/session',
];

type Method = 'get' | 'post' | 'put' | 'delete';

// A request with a valid body for each route that is not public: [route, method, path, body].
function protectedCalls(): [string, Method, string, unknown][] {
  const id = randomUUID();
  const uploadId = 'a'.repeat(26);
  const reason = 'Order 12/2026';
  const totp = code(newSecret(), 0);
  const version = '2026-12-23T10:00:00.123456Z'; // of a row of the master data
  return [
    [
      'DELETE /admin/v1/staff/:id/permissions/:grantId',
      'delete',
      `${STAFF}/${id}/permissions/${randomUUID()}`,
      { reason },
    ],
    ['GET /admin/v1/audit/chains', 'get', '/admin/v1/audit/chains', undefined],
    ['GET /admin/v1/audit/events', 'get', '/admin/v1/audit/events', undefined],
    ['GET /admin/v1/audit/events/:id', 'get', '/admin/v1/audit/events/1', undefined],
    ['GET /admin/v1/audit/export', 'get', '/admin/v1/audit/export', undefined],
    [
      'GET /admin/v1/candidate-locks/:candidateId',
      'get',
      `/admin/v1/candidate-locks/${id}`,
      undefined,
    ],
    [
      'POST /admin/v1/candidate-locks/:candidateId/lock',
      'post',
      `/admin/v1/candidate-locks/${id}/lock`,
      { reason },
    ],
    [
      'POST /admin/v1/candidate-locks/:candidateId/unlock',
      'post',
      `/admin/v1/candidate-locks/${id}/unlock`,
      { reason },
    ],
    ['GET /admin/v1/contact-requests', 'get', '/admin/v1/contact-requests', undefined],
    ['GET /admin/v1/contact-requests/:id', 'get', `/admin/v1/contact-requests/${id}`, undefined],
    [
      'GET /admin/v1/contact-requests/candidates/:candidateId',
      'get',
      `/admin/v1/contact-requests/candidates/${id}`,
      undefined,
    ],
    ['GET /admin/v1/dashboard/drives', 'get', '/admin/v1/dashboard/drives', undefined],
    [
      'GET /admin/v1/dashboard/drives/:driveCode/statistics',
      'get',
      `/admin/v1/dashboard/drives/${D1}/statistics`,
      undefined,
    ],
    ['GET /admin/v1/drive-drafts', 'get', '/admin/v1/drive-drafts', undefined],
    ['GET /admin/v1/drive-drafts/:id', 'get', `/admin/v1/drive-drafts/${id}`, undefined],
    [
      'GET /admin/v1/drive-drafts/:id/check',
      'get',
      `/admin/v1/drive-drafts/${id}/check`,
      undefined,
    ],
    [
      'GET /admin/v1/drive-drafts/:id/results',
      'get',
      `/admin/v1/drive-drafts/${id}/results`,
      undefined,
    ],
    [
      'GET /admin/v1/drive-drafts/:id/seat-matrix',
      'get',
      `/admin/v1/drive-drafts/${id}/seat-matrix`,
      undefined,
    ],
    ['GET /admin/v1/drives', 'get', '/admin/v1/drives', undefined],
    [
      'GET /admin/v1/drives/:driveCode/compare',
      'get',
      '/admin/v1/drives/kp_cons_2024/compare?from=1&to=2',
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/holds',
      'get',
      '/admin/v1/drives/kp_cons_2024/holds',
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/holds/:id',
      'get',
      `/admin/v1/drives/kp_cons_2024/holds/${id}`,
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/official-pdf',
      'get',
      '/admin/v1/drives/kp_cons_2024/official-pdf',
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/official-pdf/:uploadId/link',
      'get',
      `/admin/v1/drives/kp_cons_2024/official-pdf/${uploadId}/link`,
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/versions',
      'get',
      '/admin/v1/drives/kp_cons_2024/versions',
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/versions/:version',
      'get',
      '/admin/v1/drives/kp_cons_2024/versions/1',
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/versions/:version/files/:name',
      'get',
      '/admin/v1/drives/kp_cons_2024/versions/1/files/config',
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/versions/:version/recheck',
      'get',
      '/admin/v1/drives/kp_cons_2024/versions/2/recheck',
      undefined,
    ],
    [
      'GET /admin/v1/drives/:driveCode/versions/:version/recheck/export',
      'get',
      '/admin/v1/drives/kp_cons_2024/versions/2/recheck/export?list=fee_changes',
      undefined,
    ],
    ['GET /admin/v1/duplicates', 'get', '/admin/v1/duplicates', undefined],
    ['GET /admin/v1/duplicates/:id', 'get', `/admin/v1/duplicates/${id}`, undefined],
    [
      'GET /admin/v1/helpdesk/candidates/:candidateId',
      'get',
      `/admin/v1/helpdesk/candidates/${id}`,
      undefined,
    ],
    [
      'GET /admin/v1/helpdesk/candidates/:candidateId/files/:driveCode/:slot/link',
      'get',
      `/admin/v1/helpdesk/candidates/${id}/files/${D1}/photo/link`,
      undefined,
    ],
    ['GET /admin/v1/master-data/:list', 'get', '/admin/v1/master-data/states', undefined],
    [
      'GET /admin/v1/master-data/:list/:code',
      'get',
      '/admin/v1/master-data/states/IN-WB',
      undefined,
    ],
    ['GET /admin/v1/master-data/export', 'get', '/admin/v1/master-data/export', undefined],
    ['GET /admin/v1/me', 'get', ME, undefined],
    ['GET /admin/v1/probe/drives/:d/boards/:b/verification', 'get', PV(D1, 'B1'), undefined],
    ['GET /admin/v1/probe/drives/:d/dashboard', 'get', PD(D1), undefined],
    ['GET /admin/v1/probe/drives/:d/helpdesk', 'get', PH(D1), undefined],
    ['GET /admin/v1/probe/drives/:d/verification', 'get', PVD(D1), undefined],
    ['GET /admin/v1/session', 'get', SESSION, undefined],
    ['GET /admin/v1/staff', 'get', STAFF, undefined],
    ['GET /admin/v1/staff/:id', 'get', `${STAFF}/${id}`, undefined],
    [
      'POST /admin/v1/contact-requests',
      'post',
      '/admin/v1/contact-requests',
      {
        candidateId: id,
        lost: 'mobile',
        newMobile: '9876543210',
        proofKind: 'madhyamik_admit',
        proofReference: 'REF-1',
        reason,
      },
    ],
    [
      'POST /admin/v1/contact-requests/:id/cancel',
      'post',
      `/admin/v1/contact-requests/${id}/cancel`,
      { reason },
    ],
    [
      'POST /admin/v1/contact-requests/find',
      'post',
      '/admin/v1/contact-requests/find',
      { kind: 'mobile', value: '9876543210' },
    ],
    [
      'POST /admin/v1/drive-drafts',
      'post',
      '/admin/v1/drive-drafts',
      { sourceDrive: 'kp_cons_2024', sourceVersion: 1, driveCode: 'kp_cons_2027' },
    ],
    [
      'POST /admin/v1/drive-drafts/:id/basic',
      'post',
      `/admin/v1/drive-drafts/${id}/basic`,
      {
        revision: 1,
        part: 'names',
        names: { nameEn: 'KP Constable', nameBn: 'কনস্টেবল', advertisementNo: 'KPC/2027' },
      },
    ],
    [
      'POST /admin/v1/drive-drafts/:id/discard',
      'post',
      `/admin/v1/drive-drafts/${id}/discard`,
      { revision: 1, reason: 'Wrong source version' },
    ],
    [
      'POST /admin/v1/drive-drafts/:id/next-version',
      'post',
      `/admin/v1/drive-drafts/${id}/next-version`,
      { revision: 1 },
    ],
    [
      'POST /admin/v1/drive-drafts/:id/results/accept',
      'post',
      `/admin/v1/drive-drafts/${id}/results/accept`,
      { revision: 1, reason: 'Order 12/2026', candidateIds: ['c1'] },
    ],
    [
      'POST /admin/v1/drive-drafts/:id/seat-matrix',
      'post',
      `/admin/v1/drive-drafts/${id}/seat-matrix`,
      { revision: 1, kinds: [], posts: [] },
    ],
    [
      'POST /admin/v1/drive-drafts/:id/send',
      'post',
      `/admin/v1/drive-drafts/${id}/send`,
      { revision: 1, reason: 'Order 12/2026' },
    ],
    [
      'POST /admin/v1/drive-drafts/:id/send/cancel',
      'post',
      `/admin/v1/drive-drafts/${id}/send/cancel`,
      { requestId: id },
    ],
    [
      'POST /admin/v1/drives/:driveCode/holds/:id/decision',
      'post',
      `/admin/v1/drives/kp_cons_2024/holds/${id}/decision`,
      { decision: 'release', reason },
    ],
    [
      'POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/approve',
      'post',
      `/admin/v1/drives/kp_cons_2024/official-pdf/${uploadId}/approve`,
      {},
    ],
    [
      'POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/confirm',
      'post',
      `/admin/v1/drives/kp_cons_2024/official-pdf/${uploadId}/confirm`,
      {},
    ],
    [
      'POST /admin/v1/drives/:driveCode/official-pdf/:uploadId/remove',
      'post',
      `/admin/v1/drives/kp_cons_2024/official-pdf/${uploadId}/remove`,
      { reason, state: 'waiting' },
    ],
    [
      'POST /admin/v1/drives/:driveCode/official-pdf/uploads',
      'post',
      '/admin/v1/drives/kp_cons_2024/official-pdf/uploads',
      { contentType: 'application/pdf', sizeBytes: 5000, sha256: `${'A'.repeat(43)}=` },
    ],
    [
      'POST /admin/v1/drives/:driveCode/versions/:version/approve',
      'post',
      '/admin/v1/drives/kp_cons_2024/versions/2/approve',
      { contentHash: '0'.repeat(64) },
    ],
    [
      'POST /admin/v1/drives/:driveCode/versions/:version/prepare',
      'post',
      '/admin/v1/drives/kp_cons_2024/versions/2/prepare',
      {},
    ],
    [
      'POST /admin/v1/drives/:driveCode/versions/:version/publish',
      'post',
      '/admin/v1/drives/kp_cons_2024/versions/2/publish',
      {},
    ],
    [
      'POST /admin/v1/drives/:driveCode/versions/:version/recheck/approve',
      'post',
      '/admin/v1/drives/kp_cons_2024/versions/2/recheck/approve',
      { reason },
    ],
    [
      'POST /admin/v1/drives/:driveCode/versions/:version/recheck/refuse',
      'post',
      '/admin/v1/drives/kp_cons_2024/versions/2/recheck/refuse',
      { reason },
    ],
    [
      'POST /admin/v1/drives/:driveCode/versions/:version/refuse',
      'post',
      '/admin/v1/drives/kp_cons_2024/versions/2/refuse',
      { reason },
    ],
    [
      'POST /admin/v1/drives/:driveCode/versions/:version/withdraw',
      'post',
      '/admin/v1/drives/kp_cons_2024/versions/2/withdraw',
      { reason },
    ],
    [
      'POST /admin/v1/duplicates/:id/decision',
      'post',
      `/admin/v1/duplicates/${id}/decision`,
      { decision: 'duplicate', reason },
    ],
    [
      'POST /admin/v1/duplicates/:id/unlink',
      'post',
      `/admin/v1/duplicates/${id}/unlink`,
      { reasonCode: 'other', reason },
    ],
    [
      'POST /admin/v1/helpdesk/search',
      'post',
      '/admin/v1/helpdesk/search',
      { kind: 'mobile', value: '9876543210' },
    ],
    [
      'POST /admin/v1/master-data/:list',
      'post',
      '/admin/v1/master-data/states',
      { code: 'IN-BR', nameEn: 'Bihar', nameBn: 'বিহার', reason },
    ],
    [
      'POST /admin/v1/master-data/:list/:code/active',
      'post',
      '/admin/v1/master-data/states/IN-WB/active',
      { active: false, version, reason },
    ],
    [
      'POST /admin/v1/master-data/:list/:code/names',
      'post',
      '/admin/v1/master-data/states/IN-WB/names',
      { nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', version, reason },
    ],
    [
      'POST /admin/v1/master-data/police-stations/:code/unit',
      'post',
      '/admin/v1/master-data/police-stations/TP111/unit',
      { commissionerate: null, version, reason },
    ],
    [
      'POST /admin/v1/messages/search',
      'post',
      '/admin/v1/messages/search',
      { kind: 'mobile', value: '9876543210' },
    ],
    ['POST /admin/v1/probe/write', 'post', PW, undefined],
    ['POST /admin/v1/session/enrol', 'post', ENROL, undefined],
    ['POST /admin/v1/session/enrol/verify', 'post', ENROL_VERIFY, { code: totp }],
    ['POST /admin/v1/session/extend', 'post', `${SESSION}/extend`, {}],
    ['POST /admin/v1/session/second-factor', 'post', SECOND_FACTOR, { code: totp }],
    [
      'POST /admin/v1/session/second-factor/renew',
      'post',
      `${SECOND_FACTOR}/renew`,
      { code: totp },
    ],
    [
      'POST /admin/v1/staff',
      'post',
      STAFF,
      { email: 'pu7@prb.example.test', name: 'DIPA DEY', role: 'prb_user', reason },
    ],
    ['POST /admin/v1/staff/:id/disable', 'post', `${STAFF}/${id}/disable`, { reason }],
    ['POST /admin/v1/staff/:id/enable', 'post', `${STAFF}/${id}/enable`, { reason }],
    ['POST /admin/v1/staff/:id/login-unlock', 'post', `${STAFF}/${id}/login-unlock`, { reason }],
    [
      'POST /admin/v1/staff/:id/permissions',
      'post',
      `${STAFF}/${id}/permissions`,
      { code: 'helpdesk.search', driveCode: D1, reason },
    ],
    ['POST /admin/v1/staff/:id/totp-reset', 'post', `${STAFF}/${id}/totp-reset`, { reason }],
    [
      'PUT /admin/v1/me/password',
      'put',
      '/admin/v1/me/password',
      { currentPassword: newSecret(), newPassword: newSecret() },
    ],
    ['PUT /admin/v1/staff/:id/role', 'put', `${STAFF}/${id}/role`, { role: 'prb_admin', reason }],
  ];
}

// A spy on each method of the prototype of the service of the app.
function spyAll(service: object, only?: readonly string[]): MockInstance[] {
  const prototype = Object.getPrototypeOf(service) as Record<string, unknown>;
  return Object.getOwnPropertyNames(prototype)
    .filter((name) => name !== 'constructor' && typeof prototype[name] === 'function')
    .filter((name) => only === undefined || only.includes(name))
    .map((name) => vi.spyOn(service as Record<string, () => unknown>, name));
}

describe('the routes of the admin group', () => {
  it('TC-R1-07-56 each route of the admin group needs a login, except the fixed public list', async () => {
    const w = world();
    await w.seed('SA1');
    const m = await w.m();
    expect(routesOf(m.app)).toEqual(ADMIN_ROUTES);
    const checked = m.app.get(StaffRouteCheck).routes();
    expect(checked.map((route) => `${route.method} ${route.path}`).sort()).toEqual(ADMIN_ROUTES);
    expect(
      checked
        .filter((route) => route.isPublic)
        .map((route) => `${route.method} ${route.path}`)
        .sort(),
    ).toEqual(PUBLIC_ROUTES);

    const spies = [
      ...spyAll(m.app.get(AuditViewService)),
      ...spyAll(m.app.get(DashboardService)),
      ...spyAll(m.app.get(DriveDraftService)),
      ...spyAll(m.app.get(DrivePublishService)),
      ...spyAll(m.app.get(OfficialPdfService)),
      ...spyAll(m.app.get(RecheckExportService)),
      ...spyAll(m.app.get(HelpdeskService)),
      ...spyAll(m.app.get(MasterDataService)),
      ...spyAll(m.app.get(MasterDataChangeService)),
      ...spyAll(m.app.get(StaffAdminService)),
      ...spyAll(m.app.get(StaffPasswordService)),
      ...spyAll(m.app.get(EnrolmentService)),
      ...spyAll(m.app.get(StaffLoginService), ['secondFactor']),
    ];
    expect(spies.length).toBeGreaterThanOrEqual(10);
    const calls = protectedCalls();
    expect(calls.map(([route]) => route).sort()).toEqual(
      ADMIN_ROUTES.filter((route) => !PUBLIC_ROUTES.includes(route)),
    );
    const before = await w.auditCounts();
    for (const [route, method, path, body] of calls) {
      const res = await m.send(method, path, body === undefined ? {} : { body });
      expect(res.status, route).toBe(401);
      expectError(res, 401, 'unauthorized');
    }
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    for (const name of Object.keys(probeCalls) as ProbeName[]) expect(probeCalls[name]).toBe(0);
    expect(await w.auditCounts()).toEqual(before);
  });

  it('TC-R1-07-36 a secret is in exactly 1 answer, and in no log line', async () => {
    const w = world();
    const sa1 = await w.seed('SA1');
    const pu3 = await w.seed('PU3');
    const m = await w.m();
    // The answers: each with the secrets that it may have.
    const answers: { res: Awaited<ReturnType<ApiApp['send']>>; allowed: string[] }[] = [];
    const tokens: string[] = [];
    const keep = (
      res: Awaited<ReturnType<ApiApp['send']>>,
      allowed: string[] = [],
    ): Awaited<ReturnType<ApiApp['send']>> => {
      answers.push({ res, allowed });
      for (const pattern of [PENDING_SET_COOKIE, SESSION_SET_COOKIE]) {
        const token = tokenIn(res, pattern);
        if (token !== undefined) tokens.push(token);
      }
      return res;
    };
    let ip = 10;
    const nextIp = (): string => `203.0.113.${String((ip += 1))}`;
    const step1 = async (at: string): Promise<string> => {
      const res = keep(
        await m.send('post', SESSION, {
          body: { email: pu3.account.email, password: pu3.password },
          ip: at,
        }),
      );
      expect(res.status).toBe(200);
      return `__Host-prb_staff_pending=${tokenIn(res, PENDING_SET_COOKIE) ?? ''}`;
    };
    const cookieOf = (res: Awaited<ReturnType<ApiApp['send']>>): string =>
      `__Host-prb_staff=${tokenIn(res, SESSION_SET_COOKIE) ?? ''}`;
    const logout = async (cookie: string, at: string): Promise<void> => {
      expect(keep(await m.send('delete', SESSION, { cookie, ip: at })).status).toBe(204);
    };

    // Step 1, the enrolment start and the verify.
    let at = nextIp();
    let pending = await step1(at);
    const start = await m.send('post', ENROL, { cookie: pending, ip: at });
    expect(start.status).toBe(200);
    const secret = (start.body as { secret: string }).secret;
    keep(start, [secret]);
    const verify = await m.send('post', ENROL_VERIFY, {
      body: { code: code(secret, w.step()) },
      cookie: pending,
      ip: at,
    });
    expect(verify.status).toBe(200);
    const recoveryCodes = (verify.body as { recoveryCodes: string[] }).recoveryCodes;
    expect(recoveryCodes).toHaveLength(10);
    keep(verify, recoveryCodes);
    await logout(cookieOf(verify), at);

    // Step 1 and the second factor with a TOTP code.
    w.at(30);
    at = nextIp();
    pending = await step1(at);
    const second = keep(
      await m.send('post', SECOND_FACTOR, {
        body: { code: code(secret, w.step()) },
        cookie: pending,
        ip: at,
      }),
    );
    expect(second.status).toBe(204);
    await logout(cookieOf(second), at);

    // Step 1 and a recovery code.
    at = nextIp();
    pending = await step1(at);
    const recovery = keep(
      await m.send('post', SECOND_FACTOR, {
        body: { recoveryCode: recoveryCodes[0] },
        cookie: pending,
        ip: at,
      }),
    );
    expect(recovery.status).toBe(204);
    await logout(cookieOf(recovery), at);

    // Step 1, 5 wrong codes, then step 1 is locked.
    at = nextIp();
    pending = await step1(at);
    const s = w.step();
    const accepted = [s - 1, s, s + 1].map((step) => code(secret, step));
    const wrong: string[] = [];
    for (let value = 100000; wrong.length < 5; value += 1) {
      if (!accepted.includes(String(value))) wrong.push(String(value));
    }
    for (const value of wrong) {
      const res = keep(
        await m.send('post', SECOND_FACTOR, { body: { code: value }, cookie: pending, ip: at }),
      );
      expectError(res, 401, 'second_factor_invalid');
    }
    at = nextIp();
    const locked = keep(
      await m.send('post', SESSION, {
        body: { email: pu3.account.email, password: pu3.password },
        ip: at,
      }),
    );
    expectError(locked, 429, 'too_many_requests');

    // SA1 creates pu7: the first password.
    at = nextIp();
    const admin = await w.login(m, sa1, { ip: at });
    const created = await m.send('post', STAFF, {
      cookie: admin,
      ip: at,
      body: {
        email: 'pu7@prb.example.test',
        name: 'DIPA DEY',
        role: 'prb_user',
        reason: 'Order 12/2026',
      },
    });
    expect(created.status).toBe(201);
    const firstPassword = (created.body as { initialPassword: string }).initialPassword;
    expect(firstPassword).toHaveLength(20);
    keep(created, [firstPassword]);

    // Each secret is only in its own answer: not in another body, not in a header (without the
    // Set-Cookie of the tokens), not in a log line.
    const secrets = [secret, ...recoveryCodes, firstPassword, pu3.password, sa1.password];
    expect(answers).toHaveLength(18);
    for (const { res, allowed } of answers) {
      const others = secrets.filter((one) => !allowed.includes(one));
      expectNoSecret(res.text, others);
      const headers = { ...(res.headers as Record<string, unknown>) };
      delete headers['set-cookie'];
      expectNoSecret(JSON.stringify(headers), secrets);
      expectNoSecret(setCookiesOf(res).join('\n'), secrets);
    }
    expect(tokens).toHaveLength(7);
    expectNoSecret(m.logs.text, [
      ...secrets,
      ...tokens,
      ...(sa1.totpSecret === null ? [] : [sa1.totpSecret]),
    ]);
    // Each staff_* log line names the account or the masked e-mail.
    const staffLines = records(m).filter(
      (line) => typeof line.event === 'string' && line.event.startsWith('staff_'),
    );
    expect(staffLines.length).toBeGreaterThanOrEqual(10);
    for (const line of staffLines) {
      const named =
        (typeof line.accountId === 'string' && line.accountId !== '') ||
        (typeof line.emailMasked === 'string' && line.emailMasked !== '');
      expect(named, String(line.event)).toBe(true);
    }
    expect(
      staffLines.filter((line) => line.accountId === pu3.account.id).map((line) => line.event),
    ).toEqual(
      expect.arrayContaining([
        'staff_login_succeeded',
        'staff_logout',
        'staff_second_factor_locked',
      ]),
    );
  });
});
