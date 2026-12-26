import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

interface Compose {
  services: Record<
    string,
    {
      image?: string;
      ports?: string[];
      healthcheck?: { test?: string[] };
      entrypoint?: string[];
      command?: string[];
      environment?: Record<string, string>;
      volumes?: string[];
    }
  >;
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

  it('C18 (R1-03, N1) s3-init makes the bucket prb-audit-dev with Object Lock, and s3 waits for both buckets', () => {
    const compose = parse(
      readFileSync(`${repoRoot}infra/dev/docker-compose.yml`, 'utf8'),
    ) as Compose;
    const init = (compose.services['s3-init']?.command ?? []).join('\n');
    expect(init).toMatch(/s3\.bucket\.create -name prb-audit-dev -withLock/);
    expect(init).toContain('http://s3:9000/prb-audit-dev');
    expect(init).toContain('s3.bucket.create -name prb-dev');
    const health = (compose.services.s3?.healthcheck?.test ?? []).join(' ');
    expect(health).toContain('http://127.0.0.1:9000/prb-dev');
    expect(health).toContain('http://127.0.0.1:9000/prb-audit-dev');
  });

  it('L8 (R1-15) s3-init sets the CORS of the bucket prb-dev for the portal and the console origin only (TC-R1-131-34)', () => {
    const compose = parse(
      readFileSync(`${repoRoot}infra/dev/docker-compose.yml`, 'utf8'),
    ) as Compose;
    const init = (compose.services['s3-init']?.command ?? []).join('\n');
    // 1 PutBucketCors of prb-dev: PUT and GET from http://localhost:3101 (PORTAL_ORIGIN) and
    // http://localhost:3102 (CONSOLE_ORIGIN: the upload of the official PDF, R1-131).
    const line = init.split('\n').find((text) => text.includes('http://s3:9000/prb-dev?cors'));
    expect(line).toBeDefined();
    expect(line).toMatch(/\bcurl\b.*-X PUT/);
    const origins = [...(line ?? '').matchAll(/<AllowedOrigin>([^<]*)<\/AllowedOrigin>/g)];
    expect(origins.map((match) => match[1])).toEqual([
      'http://localhost:3101',
      'http://localhost:3102',
    ]);
    const methods = [...(line ?? '').matchAll(/<AllowedMethod>([^<]*)<\/AllowedMethod>/g)];
    expect(methods.map((match) => match[1]).sort()).toEqual(['GET', 'PUT']);
    // The s3 server keeps its default; no flag opens it more.
    const s3 = (compose.services.s3?.command ?? []).join('\n');
    expect(s3).not.toContain('allowedOrigins');
  });

  it('C18 (R1-03, SSE) s3 sets the SSE key-encryption key from its data volume; no key text is in a file', () => {
    const text = readFileSync(`${repoRoot}infra/dev/docker-compose.yml`, 'utf8');
    const s3 = (parse(text) as Compose).services.s3;
    expect(s3?.volumes).toContain('s3-data:/data');
    const script = [...(s3?.entrypoint ?? []), ...(s3?.command ?? [])].join('\n');
    // Made once, on the first start, from random bytes, and kept in the data volume.
    expect(script).toContain('/data/sse.kek');
    expect(script).toContain('/dev/urandom');
    expect(script).toMatch(/export WEED_S3_SSE_KEK/);
    expect(script).toMatch(/WEED_S3_SSE_KEK=\$\$?\(cat \/data\/sse\.kek\)/);
    // Then the image entrypoint starts the server as before.
    expect(script).toMatch(/exec \/entrypoint\.sh server -dir=\/data /);
    expect(s3?.environment?.WEED_S3_SSE_KEK).toBeUndefined();
    // No key as text: no 64 hex digits (other than an image digest), here or in .env.example.
    const example = readFileSync(`${repoRoot}.env.example`, 'utf8');
    for (const file of [text, example]) {
      expect(file.replaceAll(/@sha256:[0-9a-f]{64}/g, '')).not.toMatch(/[0-9a-f]{64}/i);
      expect(file).not.toMatch(/WEED_S3_SSE_KEK\s*[:=]\s*['"]?[0-9a-z]/i);
    }
  });
});
