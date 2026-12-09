import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadMasters, saveSection } from '../lib/candidate-api.client.js';

interface Call {
  url: string;
  init: RequestInit | undefined;
}

// fetch answers with the status and the JSON body; each call is recorded.
function answer(status: number, body: unknown): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the API calls of the profile forms in the browser', () => {
  it('TC-R1-12-67 (client) saveSection sends 1 PUT with JSON to the same origin; 200 is saved', async () => {
    const calls = answer(200, { version: 1 });
    await expect(saveSection('personal', { version: 0 })).resolves.toEqual({ status: 'saved' });
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toBe('/candidate/v1/profile/personal');
    expect(call?.init?.method).toBe('PUT');
    expect(call?.init?.body).toBe('{"version":0}');
    expect(new Headers(call?.init?.headers).get('content-type')).toBe('application/json');
    expect(call?.init?.credentials).toBe('same-origin');
    expect(call?.init?.cache).toBe('no-store');
  });

  it('TC-R1-12-68 (client) 422 profile_invalid gives the fields; 422 aadhaar_invalid', async () => {
    const fields = [{ path: 'permanent.policeStationCode', code: 'master_mismatch' }];
    answer(422, { error: 'profile_invalid', requestId: 'r', fields });
    await expect(saveSection('address', {})).resolves.toEqual({ status: 'invalid', fields });
    answer(422, { error: 'aadhaar_invalid', requestId: 'r' });
    await expect(saveSection('aadhaar', {})).resolves.toEqual({ status: 'aadhaar_invalid' });
    answer(422, { error: 'profile_invalid', requestId: 'r', fields: 'x' });
    await expect(saveSection('address', {})).resolves.toEqual({ status: 'failed' });
  });

  it('TC-R1-12-73 (client) 409 is conflict; 401 is unauthorized; each other answer is failed', async () => {
    answer(409, { error: 'profile_changed', requestId: 'r' });
    await expect(saveSection('personal', {})).resolves.toEqual({ status: 'conflict' });
    answer(401, { error: 'unauthorized', requestId: 'r' });
    await expect(saveSection('education', {})).resolves.toEqual({ status: 'unauthorized' });
    for (const status of [400, 403, 404, 500, 503]) {
      answer(status, { error: 'x', requestId: 'r' });
      await expect(saveSection('languages', {})).resolves.toEqual({ status: 'failed' });
    }
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')));
    await expect(saveSection('personal', {})).resolves.toEqual({ status: 'failed' });
  });

  it('TC-R1-12-69 (client) loadMasters reads a list; an error gives undefined', async () => {
    const states = [{ code: 'IN-AS', nameEn: 'Assam', nameBn: 'আসাম' }];
    let calls = answer(200, states);
    await expect(loadMasters('states')).resolves.toEqual(states);
    expect(calls[0]?.url).toBe('/candidate/v1/masters/states');
    expect(calls[0]?.init?.method ?? 'GET').toBe('GET');
    const list = [{ code: 'TP211', nameEn: 'Kotwali', nameBn: 'কোতোয়ালি' }];
    calls = answer(200, list);
    await expect(loadMasters('districts/TD1/police-stations')).resolves.toEqual(list);
    expect(calls[0]?.url).toBe('/candidate/v1/masters/districts/TD1/police-stations');
    expect(calls[0]?.init?.method ?? 'GET').toBe('GET');
    answer(404, { error: 'not_found', requestId: 'r' });
    await expect(loadMasters('districts/TD9/police-stations')).resolves.toBeUndefined();
    answer(200, { not: 'a list' });
    await expect(loadMasters('districts')).resolves.toBeUndefined();
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')));
    await expect(loadMasters('districts')).resolves.toBeUndefined();
  });
});
