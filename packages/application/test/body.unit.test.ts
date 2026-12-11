import { describe, expect, it } from 'vitest';
import { parseSaveBody } from '../src/body.js';

describe('parseSaveBody', () => {
  it.each([
    ['an array', []],
    ['a text', 'x'],
    ['null', null],
    ['an empty object', {}],
    ['a version as a text', { version: '1', values: {} }],
    ['the version 0', { version: 0, values: {} }],
    ['a version with decimals', { version: 1.5, values: {} }],
    ['a version above 2147483647', { version: 2147483648, values: {} }],
    ['no values', { version: 1 }],
    ['values as an array', { version: 1, values: [] }],
    ['values as null', { version: 1, values: null }],
    ['values with another prototype', { version: 1, values: new Date(0) }],
    ['another key', { version: 1, values: {}, candidateId: 'x' }],
  ])('TC-R1-14-30 (body) refuses %s', (_name, body) => {
    expect(parseSaveBody(body)).toBeNull();
  });

  it('TC-R1-14-30 (body) refuses a version with a getter', () => {
    const body = { values: {} };
    Object.defineProperty(body, 'version', { get: () => 1, enumerable: true });
    expect(parseSaveBody(body)).toBeNull();
  });

  it('TC-R1-14-30 (body) gives the version and the values of a good body', () => {
    expect(parseSaveBody({ version: 1, values: {} })).toEqual({ version: 1, values: {} });
    const values = { service_group: 'N' };
    const parsed = parseSaveBody(
      JSON.parse('{"version":2147483647,"values":{"service_group":"N"}}'),
    );
    expect(parsed).toEqual({ version: 2147483647, values });
  });

  it('TC-R1-14-30 (body) accepts values with no prototype', () => {
    const values = Object.create(null) as Record<string, unknown>;
    values.nco = false;
    expect(parseSaveBody({ version: 3, values })).toEqual({ version: 3, values: { nco: false } });
  });
});
