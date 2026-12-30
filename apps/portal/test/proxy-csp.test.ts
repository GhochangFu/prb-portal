// The CSP of the proxy adds the origin of the file store (R1-15, fact 5): the browser puts the file
// to the store (connect-src) and shows the preview from it (img-src). Only that origin is added.
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { proxy } from '../proxy.js';

const NONCE = /'nonce-[^']+'/g;

// The directives of the CSP of a request, with the nonce replaced by 'nonce'.
function directives(): Map<string, string> {
  const csp = proxy(new NextRequest('http://localhost/drives/wbp_cons_2024/apply')).headers.get(
    'Content-Security-Policy',
  );
  const map = new Map<string, string>();
  for (const part of (csp ?? '').split(';')) {
    const [name = '', ...values] = part.trim().replace(NONCE, "'nonce'").split(' ');
    map.set(name, values.join(' '));
  }
  return map;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the CSP and the file store', () => {
  it('TC-R1-15-69 (proxy) the CSP adds only the storage origin', () => {
    vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', '');
    const before = directives();
    // With no setting the policy is the old text.
    expect(before.get('img-src')).toBe("'self' blob: data:");
    expect(before.get('connect-src')).toBe("'self'");
    expect([...before.keys()]).toEqual([
      'default-src',
      'script-src',
      'style-src',
      'img-src',
      'font-src',
      'connect-src',
      // R1-153: pdf.js in a worker of our own origin.
      'worker-src',
      'object-src',
      'base-uri',
      'form-action',
      'frame-ancestors',
    ]);

    vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', 'http://127.0.0.1:9000/x');
    const after = directives();
    expect(after.get('img-src')).toBe("'self' blob: data: http://127.0.0.1:9000");
    expect(after.get('connect-src')).toBe("'self' http://127.0.0.1:9000");
    // Each other directive is equal to the policy with no setting.
    for (const [name, value] of before) {
      if (name !== 'img-src' && name !== 'connect-src') expect(after.get(name), name).toBe(value);
    }
    expect([...after.keys()]).toEqual([...before.keys()]);

    // A value that is not an http or https URL adds nothing.
    for (const value of ['javascript:alert(1)', '*', 'ftp://store.example', 'not a url', ' ']) {
      vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', value);
      expect(directives(), value).toEqual(before);
    }
    vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', 'https://files.example.org');
    expect(directives().get('connect-src')).toBe("'self' https://files.example.org");
  });
});
