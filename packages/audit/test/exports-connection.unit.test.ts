// The connection functions are public exports of the package (plan change P15): the log store of
// @prb/notify opens its pool with them.
import { describe, expect, it } from 'vitest';
import { openDatabase, parseConnectionUrl } from '../src/index.js';
import type { ConnectionTarget } from '../src/index.js';

describe('exports of the connection', () => {
  it('TC-R1-05-60 (support) @prb/audit exports its connection functions', async () => {
    expect(typeof openDatabase).toBe('function');
    expect(typeof parseConnectionUrl).toBe('function');
    const target: ConnectionTarget = parseConnectionUrl(
      'postgres://app@db.example.test:6543/central',
    );
    expect(target).toStrictEqual({
      host: 'db.example.test',
      port: 6543,
      database: 'central',
      user: 'app',
      password: '',
    });
    const db = openDatabase<unknown>(target, 1);
    await db.destroy();
  });
});
