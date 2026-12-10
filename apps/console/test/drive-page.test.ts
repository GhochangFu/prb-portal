// The answer mapping of the drive configuration pages (lib/drive-page.server.ts): 5 pages use it.
// next/navigation and next/headers are replaced: each navigation function throws an error with its
// name, as the functions of Next.js stop the render.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeView } from '../lib/admin-api.server.js';
import { encodeStaff } from '../lib/staff-context.js';

class Stop extends Error {
  constructor(
    readonly kind: string,
    readonly target?: string,
  ) {
    super(kind);
  }
}

vi.mock('next/navigation', () => ({
  redirect: vi.fn((target: string) => {
    throw new Stop('redirect', target);
  }),
  forbidden: vi.fn(() => {
    throw new Stop('forbidden');
  }),
  notFound: vi.fn(() => {
    throw new Stop('notFound');
  }),
}));

const requestHeaders = new Map<string, string>();
const requestCookies = new Map<string, string>();
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve({ get: (name: string) => requestHeaders.get(name) ?? null }),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = requestCookies.get(name);
        return value === undefined ? undefined : { name, value };
      },
    }),
}));

const { AdminApiUnavailable, loadedValue, pageCall } = await import('../lib/drive-page.server.js');

const PATH = '/drives/kp_cons_2024/versions/2';
const ENDED = '/sign-in/ended?returnTo=%2Fdrives%2Fkp_cons_2024%2Fversions%2F2';
const SESSION = 'A'.repeat(43);
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const ME: MeView = {
  id: '7d0c9a36-5a8e-4b3b-9d55-0c0c7a0f6b11',
  email: 'sa1@prb.example.test',
  name: 'RINA DAS',
  role: 'super_admin',
  passwordMustChange: false,
  permissions: [],
};

// The error that the call throws (the navigation functions stop the render with an error).
function stopOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('no error');
}

afterEach(() => {
  requestHeaders.clear();
  requestCookies.clear();
});

describe('the answer mapping of the drive pages', () => {
  it('TC-R1-29-72 (pages) a 200 answer gives its value', () => {
    const value = { drives: [] };
    expect(loadedValue({ status: 'ok', value }, PATH)).toBe(value);
  });

  it('TC-R1-29-84 (pages) a 401 of the admin group gives the path of an ended session', () => {
    const stop = stopOf(() => loadedValue({ status: 'unauthorized' }, PATH));
    expect(stop).toBeInstanceOf(Stop);
    expect(stop).toMatchObject({ kind: 'redirect', target: ENDED });
  });

  it('TC-R1-29-72 (pages) a 403 of the admin group gives the 403 page', () => {
    expect(stopOf(() => loadedValue({ status: 'forbidden' }, PATH))).toMatchObject({
      kind: 'forbidden',
    });
  });

  it('TC-R1-29-80 (pages) a 404 of the admin group gives the not-found page', () => {
    expect(stopOf(() => loadedValue({ status: 'not_found' }, PATH))).toMatchObject({
      kind: 'notFound',
    });
  });

  it('TC-R1-29-79 (pages) no answer gives the error page with no detail', () => {
    const stop = stopOf(() => loadedValue({ status: 'unavailable' }, PATH));
    expect(stop).toBeInstanceOf(AdminApiUnavailable);
    expect((stop as Error).message).toBe('admin_api_unavailable');
  });
});

describe('the request values of a drive page', () => {
  it('TC-R1-29-84 (pages) no session cookie or a bad one gives the path of an ended session', async () => {
    await expect(pageCall(PATH)).rejects.toMatchObject({ kind: 'redirect', target: ENDED });
    requestCookies.set('__Host-prb_staff', 'not a token');
    await expect(pageCall(PATH)).rejects.toMatchObject({ kind: 'redirect', target: ENDED });
  });

  it('TC-R1-29-74 (pages) gives the token, the values of the request and the staff member', async () => {
    requestCookies.set('__Host-prb_staff', SESSION);
    requestHeaders.set('x-forwarded-for', '203.0.113.7');
    requestHeaders.set('user-agent', 'prb-test/1.0');
    requestHeaders.set('x-prb-request-id', REQUEST_ID);
    requestHeaders.set('x-prb-staff', encodeStaff(ME));
    await expect(pageCall(PATH)).resolves.toEqual({
      token: SESSION,
      forward: { ip: '203.0.113.7', userAgent: 'prb-test/1.0', requestId: REQUEST_ID },
      me: ME,
    });
  });

  it('TC-R1-29-74 (pages) with no staff header the page shows no control', async () => {
    requestCookies.set('__Host-prb_staff', SESSION);
    const call = await pageCall(PATH);
    expect(call.me).toBeUndefined();
    expect(call.forward.ip).toBeUndefined();
    expect(call.forward.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
