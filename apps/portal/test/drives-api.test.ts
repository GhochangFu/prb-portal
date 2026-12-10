// The server call of the drive list page to the candidate group C (R1-13).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDrives } from '../lib/candidate-api.server.js';

const TOKEN = 'a'.repeat(43);
const LIST = { drives: [] };

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('the server call of the drive list', () => {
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

  it('R1-13 (support) no session gives unauthorized and calls nothing', async () => {
    expect(await loadDrives(undefined)).toStrictEqual({ status: 'unauthorized' });
    expect(await loadDrives('')).toStrictEqual({ status: 'unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('R1-13 (support) sends only the session cookie with no-store to /candidate/v1/drives', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, LIST));
    expect(await loadDrives(TOKEN)).toStrictEqual({ status: 'ok', value: LIST });
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:3104/candidate/v1/drives', {
      headers: { cookie: `__Host-prb_session=${TOKEN}` },
      cache: 'no-store',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
  });

  it('R1-13 (support) 401 gives unauthorized; each other status throws', async () => {
    fetchMock.mockResolvedValueOnce(answer(401, { error: 'unauthorized' }));
    expect(await loadDrives(TOKEN)).toStrictEqual({ status: 'unauthorized' });
    fetchMock.mockResolvedValueOnce(answer(500, { error: 'internal_error' }));
    await expect(loadDrives(TOKEN)).rejects.toThrow('candidate_api_500');
  });

  it('R1-13 (gate) an answer with another shape throws; it is not cast', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { drives: [{ driveCode: 'x' }] }));
    await expect(loadDrives(TOKEN)).rejects.toThrow('candidate_api_bad_answer');
    fetchMock.mockResolvedValueOnce(answer(200, { items: [] }));
    await expect(loadDrives(TOKEN)).rejects.toThrow('candidate_api_bad_answer');
  });
});
