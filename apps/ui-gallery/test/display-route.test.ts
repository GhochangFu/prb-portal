// POST /display of the gallery (R1-58 plan P13): 303 to returnTo with the closed values of size
// and theme in the query, and never to another site.
import { describe, expect, it } from 'vitest';
import { POST } from '../app/display/route.js';

function post(fields: Record<string, string>): Promise<Response> {
  const body = new URLSearchParams(fields);
  return POST(
    new Request('http://127.0.0.1/display', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    }),
  );
}

describe('POST /display (gallery)', () => {
  it('TC-R1-58-21 (route) goes back to the fixture with the size and the theme in the query', async () => {
    const res = await post({ returnTo: '/portal-shell?signedIn=1', size: '120', theme: 'dark' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/portal-shell?signedIn=1&size=120&theme=dark');
  });

  it('TC-R1-58-21 (route) ignores a value outside the closed lists', async () => {
    const res = await post({ returnTo: '/layout-a', size: '150', theme: '<script>' });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/layout-a');
  });

  it('TC-R1-58-21 (route) never goes to another site', async () => {
    for (const returnTo of ['https://evil.example/', '//evil.example/x']) {
      const res = await post({ returnTo, size: '90' });
      expect(res.status).toBe(303);
      const location = res.headers.get('location') ?? '';
      expect(location.startsWith('/')).toBe(true);
      expect(location.startsWith('//')).toBe(false);
      expect(location).not.toContain('evil.example');
    }
  });

  it('TC-R1-58-21 (route) a body that is not a form gives the home path', async () => {
    const res = await POST(
      new Request('http://127.0.0.1/display', { method: 'POST', body: 'x', headers: {} }),
    );
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/');
  });
});
