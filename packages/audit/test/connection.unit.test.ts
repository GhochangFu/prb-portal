// The connection URL of the chain check: the same rules as the connection of @prb/db (plan change
// P4). The server, the login and the SSL settings come from the URL.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseConnectionUrl } from '../src/connection.js';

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
    expect(parseConnectionUrl('postgres://u:p@h/d?sslmode=no-verify')).toEqual({
      ...BASE,
      ssl: { rejectUnauthorized: false },
    });
    const files = `sslrootcert=${join(dir, 'ca.pem')}&sslcert=${join(dir, 'cert.pem')}&sslkey=${join(dir, 'key.pem')}`;
    expect(parseConnectionUrl(`postgres://u:p@h/d?sslmode=verify-full&${files}`)).toEqual({
      ...BASE,
      ssl: { ca: 'test-ca\n', cert: 'test-cert\n', key: 'test-key\n' },
    });
  });
});
