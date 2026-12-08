import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(path: string): Buffer {
  return readFileSync(new URL(path, import.meta.url));
}

describe('the route POST /display', () => {
  it('TC-R1-38-30 (copy) the console route is a copy of the portal route', () => {
    // One text for the 2 apps: a change (a new field, the Secure rule) goes into both.
    const console = read('../app/display/route.ts');
    const portal = read('../../portal/app/display/route.ts');
    expect(console.equals(portal)).toBe(true);
  });
});
