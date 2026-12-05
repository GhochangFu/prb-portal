import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

interface Compose {
  services: Record<string, { image?: string; ports?: string[]; healthcheck?: { test?: string[] } }>;
}

function tagOf(image: string | undefined): string {
  return (image ?? '').split('@')[0]?.split(':')[1] ?? '';
}

describe('infra/dev/docker-compose.yml', () => {
  it('TC-R1-01-39 publishes ports on 127.0.0.1 only and uses PostgreSQL 16 and Redis 7', () => {
    const compose = parse(
      readFileSync(`${repoRoot}infra/dev/docker-compose.yml`, 'utf8'),
    ) as Compose;
    const ports = Object.values(compose.services).flatMap((s) => s.ports ?? []);
    expect(ports.length).toBeGreaterThan(0);
    for (const port of ports) expect(port.startsWith('127.0.0.1:')).toBe(true);
    expect(tagOf(compose.services.postgres?.image)).toMatch(/^16/);
    expect(tagOf(compose.services.redis?.image)).toMatch(/^7/);
  });

  it('TC-R1-01-45 checks the PostgreSQL health over TCP', () => {
    const compose = parse(
      readFileSync(`${repoRoot}infra/dev/docker-compose.yml`, 'utf8'),
    ) as Compose;
    const test = (compose.services.postgres?.healthcheck?.test ?? []).join(' ');
    expect(test).toContain('pg_isready');
    expect(test).toMatch(/-h 127\.0\.0\.1/);
  });
});
