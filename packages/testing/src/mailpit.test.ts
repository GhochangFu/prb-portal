import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAILPIT_IMAGE, startMailpit, type StartedMailpit } from './mailpit.js';

const COMPOSE_FILE = new URL('../../../infra/dev/docker-compose.yml', import.meta.url);

let mailpit: StartedMailpit;

beforeAll(async () => {
  mailpit = await startMailpit();
}, 180_000);

afterAll(async () => {
  await mailpit.stop();
});

// The image line of the service mailpit (the package has no YAML parser).
async function composeImage(): Promise<string> {
  const lines = (await readFile(COMPOSE_FILE, 'utf8')).split('\n');
  const start = lines.indexOf('  mailpit:');
  expect(start).toBeGreaterThan(-1);
  const line = lines.slice(start + 1).find((l) => l.trim().startsWith('image:'));
  expect(line).toBeDefined();
  return (line ?? '').trim().slice('image:'.length).trim();
}

async function messages(): Promise<{ status: number; total: unknown }> {
  const response = await fetch(`${mailpit.apiUrl}/api/v1/messages`, {
    signal: AbortSignal.timeout(2000),
  });
  const body = (await response.json()) as { total?: unknown };
  return { status: response.status, total: body.total };
}

describe('startMailpit', () => {
  it('TC-R1-05-53 (support) startMailpit has the image of the dev stack and answers', async () => {
    expect(MAILPIT_IMAGE).toBe(await composeImage());
    expect(MAILPIT_IMAGE.startsWith('axllent/mailpit:')).toBe(true);
    expect(await messages()).toEqual({ status: 200, total: 0 });
    expect(mailpit.smtpUrl.startsWith('smtp://')).toBe(true);
    expect(mailpit.apiUrl.startsWith('http://')).toBe(true);

    await mailpit.stopServer();
    await expect(messages()).rejects.toThrow();

    await mailpit.startServer();
    expect((await messages()).status).toBe(200);
  });
});
