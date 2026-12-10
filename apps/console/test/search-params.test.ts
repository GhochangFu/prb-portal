// The query values of the sign-in pages (lib/search-params.ts) with readReturnTo.
import { describe, expect, it } from 'vitest';
import { readReturnTo } from '../lib/return-to';
import { queryValue } from '../lib/search-params';

describe('query of the sign-in pages', () => {
  it('TC-R1-24-73 (query) returnTo is the first value of the query, then a console path', () => {
    expect(queryValue({ returnTo: '/dashboard' }, 'returnTo')).toBe('/dashboard');
    expect(queryValue({ returnTo: ['/dashboard', '//evil.example'] }, 'returnTo')).toBe(
      '/dashboard',
    );
    expect(queryValue({}, 'returnTo')).toBeUndefined();
    expect(
      readReturnTo(queryValue({ returnTo: ['//evil.example', '/dashboard'] }, 'returnTo')),
    ).toBe('/');
  });
});
