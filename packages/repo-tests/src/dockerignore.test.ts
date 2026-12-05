import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

interface Workflow {
  jobs: Record<string, { steps?: { name?: string; run?: string }[] }>;
}

// Docker matches a .dockerignore pattern from the root of the build context. Only a `**/` prefix
// matches at each depth. Next.js copies `apps/<app>/.env` and `.env.production` into its
// standalone output, so a pattern for the root only lets an app secret into the image.
const SECRET_PATTERNS = ['.env', '.env.*', '*.pem', '*.key'];

describe('.dockerignore', () => {
  it('TC-R1-01-49 keeps secret files out of the build context at each depth, and the CI probe has an app .env', () => {
    const lines = readFileSync(`${repoRoot}.dockerignore`, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'));
    for (const pattern of SECRET_PATTERNS) {
      expect(lines).toContain(`**/${pattern}`);
    }
    expect(lines).toContain('!**/.env.example');

    const wf = parse(readFileSync(`${repoRoot}.github/workflows/ci.yml`, 'utf8')) as Workflow;
    const build = (wf.jobs.build?.steps ?? []).find((s) => s.run?.includes('docker build'));
    const script = build?.run ?? '';
    for (const file of ['.env', 'apps/$APP/.env', 'apps/$APP/.env.production']) {
      expect(script).toContain(`probe-value-1\\n' > ${file}`);
    }
    expect(script.indexOf('> apps/$APP/.env.production')).toBeLessThan(
      script.indexOf('docker build'),
    );
  });
});
