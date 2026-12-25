// TC-R1-35-26: the files that the portal and the console give to a browser have no source map and
// no name of a server setting. Runs only when IMAGES has portal or console (see
// vitest.images.config.ts). The image must be built first.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { image, imageApps } from './images.js';
import { text } from './sources.js';

// A server setting that the server code of the app reads: the same search must find it there.
const SERVER_SETTING: Record<string, string> = {
  portal: 'CANDIDATE_API_URL',
  console: 'ADMIN_API_URL',
};
// Names of .env.example that are also words of the libraries, with no secret behind them.
const PUBLIC_WORDS = new Set(['NODE_ENV', 'PORT']);

// The settings of .env.example, also the ones in a comment line (they have no value there).
function settingNames(): string[] {
  const names = [...text('.env.example').matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm)].map(
    (match) => match[1] ?? '',
  );
  return [...new Set(names)].filter((name) => !PUBLIC_WORDS.has(name)).sort();
}

function run(app: string, script: string): string[] {
  const out = execFileSync(
    'docker',
    ['run', '--rm', '--network', 'none', '--entrypoint', 'sh', image(app), '-c', script],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
  );
  return out.split('\n').filter((line) => line !== '');
}

const apps = imageApps().filter((app) => SERVER_SETTING[app] !== undefined);

describe.each(apps)('the client files of the image %s', (app) => {
  // Next.js serves these 2 folders to each browser.
  const client = `apps/${app}/.next/static apps/${app}/public`;

  it('TC-R1-35-26 have no source map', () => {
    const scripts = run(app, `find ${client} -type f -name '*.js'`);
    expect(scripts.length).toBeGreaterThan(10);
    expect(run(app, `find ${client} -type f -name '*.map'`)).toEqual([]);
    expect(run(app, `grep -rlE '[#@] ?sourceMappingURL=' ${client}; true`)).toEqual([]);
  });

  it('TC-R1-35-26 have no name of a server setting', () => {
    const names = settingNames();
    expect(names.length).toBeGreaterThan(80);
    expect(names).toEqual(expect.arrayContaining(['SESSION_HMAC_KEY', 'CENTRAL_DATABASE_URL']));
    const search = (where: string): string[] =>
      run(app, `grep -rhowE '${names.join('|')}|NEXT_PUBLIC_[A-Z0-9_]+' ${where} | sort -u`);
    // The same search finds a setting in the server code, so it works in the built files.
    expect(search(`apps/${app}/.next/server`)).toContain(SERVER_SETTING[app]);
    expect(search(client)).toEqual([]);
  });
});
