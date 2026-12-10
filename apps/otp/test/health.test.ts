// The health route of the OTP service (owner decision O1): Redis only, each check 2 s at most, and
// no technical detail in the answer.
import type { INestApplication } from '@nestjs/common';
import { startOwnRedis } from '@prb/testing';
import type { OwnRedis } from '@prb/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.factory.js';
import { LogCapture, testConfig } from './helpers.js';

let own: OwnRedis | undefined;
let app: INestApplication | undefined;

beforeAll(async () => {
  own = await startOwnRedis();
});

afterAll(async () => {
  await app?.close();
  await own?.stop();
});

describe('GET /health of the OTP service', () => {
  it('TC-R1-05-74 reports Redis up, then down with 503 in less than 3 s and no detail', async () => {
    if (own === undefined) throw new Error('no Redis');
    const { hostname, port } = new URL(own.url);
    app = await createApp(testConfig(own.url), { logStream: new LogCapture() });
    await app.init();
    const server = app.getHttpServer() as Parameters<typeof request>[0];

    const up = await request(server).get('/health');
    expect(up.status).toBe(200);
    expect(up.text).toBe(
      '{"status":"ok","service":"otp","checks":{"redis":"up","queueRedis":"up"}}',
    );

    await own.stopServer();
    const started = Date.now();
    const down = await request(server).get('/health');
    expect(Date.now() - started).toBeLessThan(3000);
    expect(down.status).toBe(503);
    expect(down.text).toBe(
      '{"status":"error","service":"otp","checks":{"redis":"down","queueRedis":"down"}}',
    );
    for (const res of [up, down]) {
      for (const detail of [hostname, port, 'ECONN', 'password', 'redis://']) {
        expect(res.text).not.toContain(detail);
      }
    }
  });
});
