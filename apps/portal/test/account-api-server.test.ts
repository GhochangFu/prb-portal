// The server calls of the account screens to the candidate group C: the account of the session
// for the pages, and the user of the shell header (planner decision P2).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadAccountView, loadSessionUser } from '../lib/account-api.server.js';

const TOKEN = 'a'.repeat(43);
const VIEW = {
  registrationNumber: 'WBPRB26R0000001',
  name: 'ANANYA MONDAL',
  dateOfBirth: '2001-04-15',
  mobile: '9876500001',
  email: 'ananya@example.test',
};

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('the account loader of the account screens', () => {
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

  it('TC-R1-44-40 (header user) loadSessionUser gives the name and the registration number, or nothing', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, VIEW));
    expect(await loadSessionUser(TOKEN)).toStrictEqual({
      name: 'ANANYA MONDAL',
      registrationNo: 'WBPRB26R0000001',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('http://127.0.0.1:3104/candidate/v1/account');
    expect(init?.headers).toStrictEqual({ cookie: `__Host-prb_session=${TOKEN}` });
    expect(init?.cache).toBe('no-store');
    expect(init?.signal).toBeInstanceOf(AbortSignal);

    fetchMock.mockClear();
    expect(await loadSessionUser(undefined)).toBeUndefined();
    expect(await loadSessionUser('')).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(answer(401, { error: 'unauthorized' }));
    expect(await loadSessionUser(TOKEN)).toBeUndefined();
    fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal_error' }));
    expect(await loadSessionUser(TOKEN)).toBeUndefined();
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await loadSessionUser(TOKEN)).toBeUndefined();
    fetchMock.mockResolvedValueOnce(answer(200, { registrationNumber: 'WBPRB26R0000001' }));
    expect(await loadSessionUser(TOKEN)).toBeUndefined();
  });

  it('TC-R1-44-47 (loader) loadAccountView gives unauthorized with no session', async () => {
    expect(await loadAccountView(undefined)).toStrictEqual({ status: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(answer(401, { error: 'unauthorized' }));
    expect(await loadAccountView(TOKEN)).toStrictEqual({ status: 'unauthorized' });

    fetchMock.mockResolvedValueOnce(answer(200, { ...VIEW, extra: 'x' }));
    expect(await loadAccountView(TOKEN)).toStrictEqual({ status: 'ok', value: VIEW });

    fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal_error' }));
    await expect(loadAccountView(TOKEN)).rejects.toThrow();
  });
});
