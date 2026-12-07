import { describe, expect, it } from 'vitest';
import { testPassword } from './secrets.js';

describe('testPassword', () => {
  it('gives a new value with the label for each call', () => {
    const first = testPassword('app');
    expect(first).toMatch(/^app-[0-9a-f]{24}$/);
    expect(testPassword('app')).not.toBe(first);
  });
});
