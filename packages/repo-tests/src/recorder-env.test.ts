// The settings of the recorder in .env.example (R1-108). They are comment lines: the shared .env has
// the owner login, and the recorder refuses to start beside it. Its own file is apps/recorder/.env.
import { execFileSync } from 'node:child_process';
import { parseEnv } from 'node:util';
import { ConfigError } from '@prb/config';
import { loadRecorderSettings } from '@prb/drive-config/recorder';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';
import { text } from './sources.js';

const example = text('.env.example');
const shared = parseEnv(example);

// The value of the only comment line of a setting.
function commented(name: string): string {
  const start = `# ${name}=`;
  const lines = example.split('\n').filter((line) => line.startsWith(start));
  expect(lines, name).toHaveLength(1);
  return lines[0]?.slice(start.length) ?? '';
}

function refused(env: NodeJS.ProcessEnv): string[] {
  try {
    loadRecorderSettings(env);
    return [];
  } catch (error) {
    if (error instanceof ConfigError) return error.variables;
    throw error;
  }
}

describe('the settings of the recorder in .env.example', () => {
  it('TC-R1-108-117 (example) the 2 settings are comments and good only in development', () => {
    const own = {
      RECORDER_DATABASE_URL: commented('RECORDER_DATABASE_URL'),
      RECORDER_RESERVED_DRIVE_CODES: commented('RECORDER_RESERVED_DRIVE_CODES'),
    };
    expect(shared).not.toHaveProperty('RECORDER_DATABASE_URL');
    expect(shared).not.toHaveProperty('RECORDER_RESERVED_DRIVE_CODES');
    const url = new URL(own.RECORDER_DATABASE_URL);
    const app = new URL(shared.CENTRAL_DATABASE_URL ?? '');
    expect([url.username, url.password]).toEqual(['prb_recorder', shared.PRB_RECORDER_PASSWORD]);
    expect([url.host, url.pathname]).toEqual([app.host, app.pathname]);

    expect(refused({ ...own, NODE_ENV: 'development' })).toEqual([]);
    expect(refused({ ...own, NODE_ENV: 'production' })).toEqual(['RECORDER_DATABASE_URL']);
    expect(refused(own)).toEqual(['RECORDER_DATABASE_URL']);
    // The shared file has the owner login.
    expect(refused({ ...shared, ...own })).toEqual(['MIGRATION_DATABASE_URL']);
  });

  it('TC-R1-108-117 (own file) the app reads apps/recorder/.env, and git ignores it', () => {
    expect(example).toContain('apps/recorder/.env');
    const { scripts } = JSON.parse(text('apps/recorder/package.json')) as {
      scripts: Record<string, string>;
    };
    expect(scripts.dev).toContain('node --env-file-if-exists=.env dist/main.js');
    const file = 'apps/recorder/.env';
    const ignored = execFileSync('git', ['check-ignore', '--no-index', file], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    expect(ignored.trim()).toBe(file);
  });
});
