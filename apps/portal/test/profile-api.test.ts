// The server calls of the portal to the candidate group C (planner decision P16).
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CANDIDATE_API_TIMEOUT_MS,
  SESSION_COOKIE,
  loadAccount,
  loadProfile,
} from '../lib/candidate-api.server.js';
import { candidateApiUrl } from '../lib/portal-env.js';
import { proxy } from '../proxy.js';

const TOKEN = 'a'.repeat(43);
const VIEW = { version: 0, completeSections: ['contact'] };

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('the setting CANDIDATE_API_URL', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('TC-R1-12-72 (setting) is required and is an http or https origin', () => {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    expect(candidateApiUrl()).toBe('http://127.0.0.1:3104');
    vi.stubEnv('CANDIDATE_API_URL', 'https://api.prb.example.test');
    expect(candidateApiUrl()).toBe('https://api.prb.example.test');
    for (const bad of [
      undefined,
      '',
      'ftp://127.0.0.1',
      'http://127.0.0.1:3104/candidate',
      'http://127.0.0.1:3104?a=1',
      'not a url',
      'http://user:pw@127.0.0.1',
    ]) {
      vi.stubEnv('CANDIDATE_API_URL', bad);
      expect(() => candidateApiUrl(), String(bad)).toThrow('CANDIDATE_API_URL');
    }
  });
});

describe('the session cookie and the timeout of the server calls', () => {
  it('TC-R1-12-72 (server) 1 name for the session cookie, and a timeout of 10 s on each call to C', () => {
    expect(SESSION_COOKIE).toBe('__Host-prb_session');
    expect(CANDIDATE_API_TIMEOUT_MS).toBe(10_000);
  });
});

describe('the server calls to C', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('TC-R1-12-72 (server) sends only the session cookie with no-store; no session gives unauthorized', async () => {
    expect(await loadProfile(undefined)).toStrictEqual({ status: 'unauthorized' });
    expect(await loadProfile('')).toStrictEqual({ status: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(answer(200, VIEW));
    expect(await loadProfile(TOKEN)).toStrictEqual({ status: 'ok', value: VIEW });
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:3104/candidate/v1/profile', {
      headers: { cookie: `__Host-prb_session=${TOKEN}` },
      cache: 'no-store',
      signal: expect.any(AbortSignal) as AbortSignal,
    });

    fetchMock.mockResolvedValueOnce(
      answer(200, { registrationNumber: 'WBPRB26R0000001', name: 'ANANYA MONDAL' }),
    );
    expect(await loadAccount(TOKEN)).toStrictEqual({
      status: 'ok',
      value: { registrationNumber: 'WBPRB26R0000001' },
    });
    expect(fetchMock).toHaveBeenLastCalledWith('http://127.0.0.1:3104/candidate/v1/account', {
      headers: { cookie: `__Host-prb_session=${TOKEN}` },
      cache: 'no-store',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    expect(await loadAccount(undefined)).toStrictEqual({ status: 'unauthorized' });

    fetchMock.mockResolvedValueOnce(answer(401, { error: 'unauthorized' }));
    expect(await loadProfile(TOKEN)).toStrictEqual({ status: 'unauthorized' });
    fetchMock.mockResolvedValueOnce(answer(401, { error: 'unauthorized' }));
    expect(await loadAccount(TOKEN)).toStrictEqual({ status: 'unauthorized' });
  });

  it('TC-R1-12-72 (server) each other status of C throws', async () => {
    fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal_error' }));
    await expect(loadProfile(TOKEN)).rejects.toThrow('candidate_api_500');
    fetchMock.mockResolvedValueOnce(answer(403, { error: 'forbidden' }));
    await expect(loadAccount(TOKEN)).rejects.toThrow('candidate_api_403');
  });

  it('TC-R1-12-72 (proxy) the answer of /profile and /bn/profile has Cache-Control no-store', () => {
    for (const path of ['/profile', '/bn/profile', '/profile?edit=personal']) {
      const res = proxy(new NextRequest(`http://localhost${path}`));
      expect(res.headers.get('cache-control'), path).toBe('no-store');
    }
    // R1-97 D-9: the home page has no-store also, so the page with no such rule is /drives.
    const cacheOf = (path: string): string | null =>
      proxy(new NextRequest(`http://localhost${path}`)).headers.get('cache-control');
    expect(cacheOf('/')).toBe('no-store');
    expect(cacheOf('/drives')).toBeNull();
  });
});
