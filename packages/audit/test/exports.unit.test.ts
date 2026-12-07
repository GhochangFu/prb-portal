// The job database helpers are public exports of the package.
import { describe, expect, it } from 'vitest';
import { isUnavailable, openAuditDatabases } from '../src/index.js';

describe('exports', () => {
  it('TC-R1-04-30 (exports) openAuditDatabases and isUnavailable are public', () => {
    expect(typeof openAuditDatabases).toBe('function');
    expect(typeof isUnavailable).toBe('function');
    expect(isUnavailable({ code: 'ECONNREFUSED' })).toBe(true);
    expect(isUnavailable({ code: '23505' })).toBe(false);
    expect(isUnavailable(new Error('Connection terminated unexpectedly'))).toBe(true);
  });
});
