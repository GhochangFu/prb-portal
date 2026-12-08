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

function form(fields: Readonly<Record<string, string>>): string {
  return new URLSearchParams(fields).toString();
}

async function expectNoBody(res: Response): Promise<void> {
  expect(await res.text()).toBe('');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('POST /display', () => {
  it('TC-R1-38-30 (route) sets only the cookies of the closed lists and goes back on this site only', async () => {
    vi.stubEnv('NODE_ENV', 'development');

    // (1) and (2): the same body 2 times gives the same response.
    for (let i = 0; i < 2; i += 1) {
      const res = await post(form({ theme: 'contrast', returnTo: '/bn' }));
      expect(res.status).toBe(303);
      expect(res.headers.get('Location')).toBe('/bn');
      expect(res.headers.getSetCookie()).toEqual([
        'prb_theme=contrast; Path=/; HttpOnly; SameSite=Lax',
      ]);
      await expectNoBody(res);
    }

    // (3) and (4): no open redirect.
    for (const returnTo of ['https://evil.example/', '//evil.example/x']) {
      const res = await post(form({ theme: 'dark', returnTo }));
      expect(res.status).toBe(303);
      expect(res.headers.get('Location')).toBe('/');
      expect(res.headers.getSetCookie()).toEqual([
        'prb_theme=dark; Path=/; HttpOnly; SameSite=Lax',
      ]);
      await expectNoBody(res);
    }

    // (5): values outside the closed lists set no cookie.
    const bad = await post(form({ theme: '<script>', size: '150' }));
    expect(bad.status).toBe(303);
    expect(bad.headers.get('Location')).toBe('/');
    expect(bad.headers.getSetCookie()).toEqual([]);
    await expectNoBody(bad);

    // The text size, with the theme in the same post.
    const both = await post(form({ theme: 'dark', size: '120', returnTo: '/bn/profile?tab=2' }));
    expect(both.headers.get('Location')).toBe('/bn/profile?tab=2');
    expect(both.headers.getSetCookie()).toEqual([
      'prb_theme=dark; Path=/; HttpOnly; SameSite=Lax',
      'prb_text_size=120; Path=/; HttpOnly; SameSite=Lax',
    ]);
  });

  it('TC-R1-38-30 (route) adds Secure to the cookies when NODE_ENV is production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const res = await post(form({ theme: 'contrast', size: '90', returnTo: '/bn' }));
    expect(res.status).toBe(303);
    expect(res.headers.getSetCookie()).toEqual([
      'prb_theme=contrast; Path=/; HttpOnly; SameSite=Lax; Secure',
      'prb_text_size=90; Path=/; HttpOnly; SameSite=Lax; Secure',
    ]);
  });

  it('TC-R1-38-30 (route) answers a body that is not a form with 303 to / and no cookie', async () => {
    const res = await post(JSON.stringify({ theme: 'dark', returnTo: '/bn' }), 'application/json');
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toBe('/');
    expect(res.headers.getSetCookie()).toEqual([]);
    await expectNoBody(res);
  });

  it('TC-R1-38-30 (route) exports POST only, so GET /display is 405', () => {
    expect(Object.keys(route).filter((name) => /^[A-Z]+$/.test(name))).toEqual(['POST']);
  });
});
