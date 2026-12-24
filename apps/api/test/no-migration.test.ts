import { bootstrapRoles } from '@prb/db';
import { removeContainer, testPassword } from '@prb/testing';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import request from 'supertest';
import { describe, expect, inject, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, testConfig } from './helpers.js';

describe('the API does not migrate', () => {
  it('TC-R1-02-50 the API runs no migration when it starts', async () => {
    const pgContainer = await new PostgreSqlContainer('postgres:16-alpine').start();
    const adminPassword = testPassword('admin');
    try {
      await bootstrapRoles(pgContainer.getConnectionUri(), {
        PRB_MIGRATOR_PASSWORD: testPassword('mig'),
        PRB_APP_PASSWORD: testPassword('app'),
        PRB_ADMIN_PASSWORD: adminPassword,
        PRB_OTP_DIR_PASSWORD: testPassword('otpdir'),
        PRB_RECORDER_PASSWORD: testPassword('recorder'),
      });
      const appUrl = new URL(pgContainer.getConnectionUri());
      appUrl.username = 'prb_admin';
      appUrl.password = adminPassword;
      appUrl.pathname = '/prb_central';

      const app = await createApp(
        testConfig('admin', { postgresUrl: appUrl.href, redisUrl: inject('redisUrl') }),
        { logStream: new LogCapture() },
      );
      await app.init();
      const res = await request(app.getHttpServer()).get('/health');
      expect(res.status).toBe(200);
      expect((res.body as { group: string }).group).toBe('admin');
      await app.close();

      // As superuser on prb_central: schema public has no table, view or sequence.
      const adminUrl = new URL(pgContainer.getConnectionUri());
      adminUrl.pathname = '/prb_central';
      const client = new pg.Client({ connectionString: adminUrl.href });
      await client.connect();
      try {
        const result = await client.query<{ n: number }>(
          "select count(*)::int as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','v','S')",
        );
        expect(result.rows[0]?.n).toBe(0);
      } finally {
        await client.end();
      }
    } finally {
      await removeContainer(pgContainer);
    }
  }, 120_000);
});
