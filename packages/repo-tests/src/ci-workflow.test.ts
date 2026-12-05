import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

interface Step {
  uses?: string;
  with?: Record<string, unknown>;
}
interface Job {
  permissions?: Record<string, string>;
  services?: Record<string, { image: string }>;
  steps?: Step[];
}
interface Workflow {
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

describe('.github/workflows/ci.yml', () => {
  it('TC-R1-01-40 has all gate jobs, pinned actions and least permissions', () => {
    const text = readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8');
    const wf = parse(text) as Workflow;
    expect(Object.keys(wf.jobs)).toEqual(
      expect.arrayContaining([
        'format',
        'secret-scan',
        'sast',
        'lint',
        'typecheck',
        'test',
        'dependency-scan',
        'build',
      ]),
    );
    const uses = Object.values(wf.jobs).flatMap((j) => (j.steps ?? []).map((s) => s.uses));
    for (const u of uses.filter((x): x is string => x !== undefined)) {
      expect(u).toMatch(/@[0-9a-f]{40}$/);
    }
    expect(wf.permissions).toEqual({ contents: 'read' });
    for (const [name, job] of Object.entries(wf.jobs)) {
      if (name === 'build') expect(job.permissions?.packages).toBe('write');
      else expect(job.permissions?.packages).toBeUndefined();
    }
    const push = (wf.jobs.build?.steps ?? [])
      .filter((s) => s.uses?.startsWith('docker/build-push-action@'))
      .map((s) => String(s.with?.push));
    expect(push.length).toBeGreaterThan(0);
    for (const p of push) {
      expect(p).toContain("github.event_name == 'push'");
      expect(p).toContain('refs/heads/main');
    }
    const services = Object.values(wf.jobs.test?.services ?? {}).map((s) => s.image.split('@')[0]);
    expect(services).toEqual(expect.arrayContaining(['postgres:16-alpine', 'redis:7-alpine']));
  });
});
