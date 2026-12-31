// R1-161: POST /menu-size keeps the size of the side menu in 1 cookie and goes back to this site.
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as route from '../app/menu-size/route.js';

function post(body: string, contentType = 'application/x-www-form-urlencoded'): Promise<Response> {
  return route.POST(
    new Request('http://localhost/menu-size', {
      method: 'POST',
      headers: { 'content-type': contentType },
      body,
    }),
  );
}

describe('POST /menu-size of the console', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('TC-R1-161-14 (route) sets only the 2 sizes and goes back to this site only', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const res = await post('size=small&returnTo=/drives?tab=2');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/drives?tab=2');
    expect(res.headers.getSetCookie()).toEqual([
      'prb_console_menu=small; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=31536000',
    ]);
    expect(await res.text()).toBe('');

    for (const returnTo of ['https://evil.example/', '//evil.example/x', '/\\evil.example']) {
      const out = await post(`size=full&returnTo=${encodeURIComponent(returnTo)}`);
      expect(out.headers.get('location'), returnTo).toBe('/');
    }
    for (const size of ['', 'wide', 'small; Domain=evil.example', 'x'.repeat(5000)]) {
      const out = await post(`size=${encodeURIComponent(size)}`);
      expect(out.status).toBe(303);
      expect(out.headers.getSetCookie(), size.slice(0, 20)).toEqual([]);
    }
  });

  it('TC-R1-161-14 (route) a body that is not a form sets no cookie', async () => {
    const res = await post(JSON.stringify({ size: 'small' }), 'application/json');
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/');
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it('TC-R1-161-14 (route) exports POST only, so GET gives 405', () => {
    expect(Object.keys(route).filter((name) => /^[A-Z]+$/.test(name))).toEqual(['POST']);
  });
});
