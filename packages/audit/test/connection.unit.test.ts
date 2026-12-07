// The connection URL of the chain check: the same rules as the connection of @prb/db (plan change
// P4). The server, the login and the SSL settings come from the URL.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isUnavailable, parseConnectionUrl } from '../src/connection.js';

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'prb-audit-ssl-'));
  // Fake file contents: the parser only reads the files.
  await writeFile(join(dir, 'ca.pem'), 'test-ca\n');
  await writeFile(join(dir, 'cert.pem'), 'test-cert\n');
  await writeFile(join(dir, 'key.pem'), 'test-key\n');
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const BASE = { host: 'h', port: 5432, database: 'd', user: 'u', password: 'p' };

describe('parseConnectionUrl', () => {
  it('TC-R1-03-91 (connection) the URL gives the server, the database and the login', () => {
    expect(parseConnectionUrl('postgres://u:p%40w@db.example:6543/prb_central')).toEqual({
      host: 'db.example',
      port: 6543,
      database: 'prb_central',
      user: 'u',
      password: 'p@w',
    });
    expect(parseConnectionUrl('postgres://h')).toEqual({
      host: 'h',
      port: 5432,
      database: '',
      user: '',
      password: '',
    });
  });

  it('TC-R1-03-91 (connection) the SSL settings of the URL', () => {
    expect(parseConnectionUrl('postgres://u:p@h/d?sslmode=disable')).toEqual(BASE);
    expect(parseConnectionUrl('postgres://u:p@h/d?ssl=true')).toEqual({ ...BASE, ssl: true });
    expect(parseConnectionUrl('postgres://u:p@h/d?sslmode=verify-full')).toEqual({
      ...BASE,
      ssl: {},
    });
    // sslmode=no-verify: the connection is encrypted, and the certificate is not checked. The
    // ssl object has only the one setting, and it is the boolean false.
    const { ssl: noVerify, ...noVerifyRest } = parseConnectionUrl(
      'postgres://u:p@h/d?sslmode=no-verify',
    );
    expect(noVerifyRest).toEqual(BASE);
    expect(typeof noVerify === 'object' ? Object.entries(noVerify) : noVerify).toEqual([
      ['rejectUnauthorized', false],
    ]);
    const files = `sslrootcert=${join(dir, 'ca.pem')}&sslcert=${join(dir, 'cert.pem')}&sslkey=${join(dir, 'key.pem')}`;
    expect(parseConnectionUrl(`postgres://u:p@h/d?sslmode=verify-full&${files}`)).toEqual({
      ...BASE,
      ssl: { ca: 'test-ca\n', cert: 'test-cert\n', key: 'test-key\n' },
    });
  });
});

// The errors of a database that does not answer: the same set as isUnavailable of @prb/db (R1-02).
// The link job goes on with the next drive only for these errors.
describe('isUnavailable', () => {
  const coded = (code: string): Error => Object.assign(new Error('e'), { code });

  it.each([
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'EHOSTUNREACH',
    'ENOTFOUND',
    'EPIPE',
    '57P01',
    '57P02',
    '57P03',
    '08000',
    '08001',
    '08006',
  ])('TC-R1-03-107 (isUnavailable) the code %s is unavailability', (code) => {
    expect(isUnavailable(coded(code))).toBe(true);
  });

  it.each([
    'Connection terminated unexpectedly',
    'Connection terminated due to connection timeout',
    'Client has encountered a connection error and is not queryable',
    'timeout exceeded when trying to connect',
  ])('TC-R1-03-107 (isUnavailable) the node-pg message "%s" is unavailability', (message) => {
    expect(isUnavailable(new Error(message))).toBe(true);
  });

  it('TC-R1-03-107 (isUnavailable) a SQL error or another value is not unavailability', () => {
    expect(isUnavailable(coded('23505'))).toBe(false);
    expect(isUnavailable(coded('42883'))).toBe(false);
    expect(isUnavailable(coded('57014'))).toBe(false); // query canceled: the server answers
    expect(isUnavailable(new Error('x'))).toBe(false);
    expect(isUnavailable(new Error('the Connection terminated'))).toBe(false);
    expect(isUnavailable({ code: 57 })).toBe(false);
    expect(isUnavailable(null)).toBe(false);
    expect(isUnavailable(undefined)).toBe(false);
    expect(isUnavailable('ECONNREFUSED')).toBe(false);
  });
});
