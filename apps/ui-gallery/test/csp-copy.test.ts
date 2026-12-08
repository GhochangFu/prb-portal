import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { proxy } from '../proxy.js';

function read(path: string): Buffer {
  return readFileSync(new URL(path, import.meta.url));
}

describe('the proxy of the gallery', () => {
  it('TC-R1-38-83 (csp copy) the gallery proxy is a copy of the portal proxy', () => {
    const gallery = read('../proxy.ts');
    const portal = read('../../portal/proxy.ts');
    expect(gallery.equals(portal)).toBe(true);

    const res = proxy(new NextRequest('http://localhost/x'));
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("style-src 'self' 'nonce-");
    expect(csp).toContain("font-src 'self'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).not.toContain("'unsafe-inline'");
  });
});
