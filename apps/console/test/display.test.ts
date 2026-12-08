import { afterEach, describe, expect, it, vi } from 'vitest';
import * as route from '../app/display/route.js';

function post(body: string, contentType = 'application/x-www-form-urlencoded'): Promise<Response> {
  return route.POST(
    new Request('http://localhost/display', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    }),
  );
}

async function expectNoBody(res: Response): Promise<void> {
  expect(await res.text()).toBe('');
}

describe('POST /display of the console', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('TC-R1-38-30 (console route) sets only closed values and goes back to this site only', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    // (1) and (2): the same body 2 times gives the same response.
    for (let i = 0; i < 2; i += 1) {
      const res = await post('theme=contrast&returnTo=/bn');
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/bn');
      expect(res.headers.getSetCookie()).toEqual([
        'prb_theme=contrast; Path=/; HttpOnly; SameSite=Lax',
      ]);
      await expectNoBody(res);
    }
    // (3) and (4): no open redirect.
    for (const returnTo of ['https://evil.example/', '//evil.example/x']) {
      const res = await post(`theme=dark&returnTo=${encodeURIComponent(returnTo)}`);
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe('/');
      expect(res.headers.getSetCookie()).toEqual([
        'prb_theme=dark; Path=/; HttpOnly; SameSite=Lax',
      ]);
      await expectNoBody(res);
    }
    // (5): values outside the closed lists set no cookie.
    const bad = await post(`theme=${encodeURIComponent('<script>')}&size=150`);
    expect(bad.status).toBe(303);
    expect(bad.headers.get('location')).toBe('/');
    expect(bad.headers.getSetCookie()).toEqual([]);
    await expectNoBody(bad);
    // (7): 2 posts at the same time; each response sets only its own value.
    const [dark, light] = await Promise.all([post('theme=dark'), post('theme=light')]);
    expect(dark?.headers.getSetCookie()).toEqual([
      'prb_theme=dark; Path=/; HttpOnly; SameSite=Lax',
    ]);
    expect(light?.headers.getSetCookie()).toEqual([
      'prb_theme=light; Path=/; HttpOnly; SameSite=Lax',
    ]);
  });

  it('TC-R1-38-30 (console route) adds Secure in production and sets the text size', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const res = await post('size=120&returnTo=/drives?tab=2');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/drives?tab=2');
    expect(res.headers.getSetCookie()).toEqual([
      'prb_text_size=120; Path=/; HttpOnly; SameSite=Lax; Secure',
    ]);
  });

  it('TC-R1-38-30 (console route) answers a body that is not a form with 303 to / and no cookie', async () => {
    const res = await post(JSON.stringify({ theme: 'dark', returnTo: '/x' }), 'application/json');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/');
    expect(res.headers.getSetCookie()).toEqual([]);
    await expectNoBody(res);
  });

  it('TC-R1-38-30 (console route) exports POST only, so GET gives 405', () => {
    expect(Object.keys(route).filter((name) => /^[A-Z]+$/.test(name))).toEqual(['POST']);
  });
});
