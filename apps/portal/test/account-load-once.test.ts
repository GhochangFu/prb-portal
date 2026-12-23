// The shell header and the profile page read the account of the session with 1 GET
// /candidate/v1/account for each request. The cache of React (which keeps a result only inside a
// server request) is a plain memo here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    cache: <A, R>(fn: (arg: A) => R): ((arg: A) => R) => {
      const results = new Map<A, R>();
      return (arg: A) => {
        if (!results.has(arg)) results.set(arg, fn(arg));
        return results.get(arg) as R;
      };
    },
  };
});

const { homeSessionUser, loadAccountView, loadSessionUser } =
  await import('../lib/account-api.server.js');
const { loadAccount } = await import('../lib/candidate-api.server.js');

const TOKEN = 'b'.repeat(43);
const VIEW = {
  registrationNumber: 'WBPRB26R0000001',
  name: 'ANANYA MONDAL',
  dateOfBirth: '2001-04-15',
  mobile: '9876500001',
  email: 'ananya@example.test',
};

describe('the account of the session in 1 request', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('TC-R1-44-40 (header user) the header and the profile page share 1 GET /candidate/v1/account', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(VIEW), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    // The layout (header) and the page of /profile render in 1 request.
    const [user, account, view] = await Promise.all([
      loadSessionUser(TOKEN),
      loadAccount(TOKEN),
      loadAccountView(TOKEN),
    ]);
    expect(user).toStrictEqual({ name: 'ANANYA MONDAL', registrationNo: 'WBPRB26R0000001' });
    expect(account).toStrictEqual({
      status: 'ok',
      value: { registrationNumber: 'WBPRB26R0000001' },
    });
    expect(view).toStrictEqual({ status: 'ok', value: VIEW });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:3104/candidate/v1/account');
  });

  it('TC-R1-97-94 homeSessionUser', async () => {
    const token = (n: number): string => String(n).repeat(43);
    const ok = (): Response => new Response(JSON.stringify(VIEW), { status: 200 });
    // No cookie: no call.
    expect(await homeSessionUser(undefined)).toBeUndefined();
    expect(await homeSessionUser('')).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    expect(await homeSessionUser(token(1))).toBeUndefined();
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 401 }));
    expect(await homeSessionUser(token(2))).toBeUndefined();

    // The header and the page of 1 request: 1 call.
    fetchMock.mockClear();
    fetchMock.mockResolvedValueOnce(ok());
    const users = await Promise.all([homeSessionUser(token(3)), homeSessionUser(token(3))]);
    const user = { name: 'ANANYA MONDAL', registrationNo: 'WBPRB26R0000001' };
    expect(users).toStrictEqual([user, user]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // An account request of 5 s: the page waits 2 s and shows the view of a visitor.
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            setTimeout(() => {
              resolve(ok());
            }, 5000);
          }),
      );
      const settled = vi.fn<(value: unknown) => void>();
      void homeSessionUser(token(4)).then(settled);
      await vi.advanceTimersByTimeAsync(1999);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(settled).toHaveBeenCalledExactlyOnceWith(undefined);
    } finally {
      vi.useRealTimers();
    }
  });
});
