// TC-R1-01-36: checks of the built images (TC-R1-01-37 is in images-api.test.ts). Run after
// `docker build`: IMAGES=api,worker,recorder,portal,console pnpm --filter @prb/repo-tests test:images
// The build must run with a file `.env` that has `SECRET_PROBE=probe-value-1` in the
// repository root, so that the test can show that no `.env` content goes into an image.
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { image, imageApps } from './images.js';

const apps = imageApps();

function run(app: string, script: string): string {
  return execFileSync('docker', ['run', '--rm', '--entrypoint', 'sh', image(app), '-c', script], {
    encoding: 'utf8',
  });
}

describe.each(apps)('image %s', (app) => {
  it('TC-R1-01-36 runs as a user that is not root and holds no secret file', () => {
    const uid = execFileSync('docker', ['run', '--rm', '--entrypoint', 'id', image(app), '-u'], {
      encoding: 'utf8',
    }).trim();
    expect(uid).not.toBe('0');
    expect(
      run(app, 'find . -name ".env" -o -name ".env.*" -o -name "*.pem" -o -name "*.key"').trim(),
    ).toBe('');
    expect(run(app, 'grep -r probe-value-1 . ; echo done').trim()).toBe('done');
  });
});

// TC-R1-38-09 (image): the web images serve the self-hosted fonts and the logo from `public`.
// The app copies them into `public` at build time (packages/ui/scripts/copy-assets.mjs); git
// ignores the copies. Other apps have no `public` folder, so the list is filtered.
describe.each(apps.filter((app) => app === 'portal' || app === 'console'))(
  'web image %s',
  (app) => {
    it('TC-R1-38-09 (image) holds its font files and the logo', () => {
      // The console also has the 6 files of its own fonts (R1-161).
      const files = app === 'console' ? '17' : '11';
      expect(run(app, `ls apps/${app}/public/fonts | wc -l`).trim()).toBe(files);
      expect(run(app, `test -f apps/${app}/public/logo/wbprb-logo.png && echo yes`).trim()).toBe(
        'yes',
      );
    });
  },
);

// R1-17 (lead decision L1): the worker image has Chromium for the application PDF, and the
// setting PDF_CHROMIUM_PATH names it. The check runs as the user of the image.
describe.each(apps.filter((app) => app === 'worker'))('worker image %s', (app) => {
  it('TC-R1-17-61 (image) runs Chromium as the user of the image', () => {
    expect(run(app, '/usr/bin/chromium --version >/dev/null 2>&1; echo $?').trim()).toBe('0');
    expect(run(app, 'echo "$PDF_CHROMIUM_PATH"').trim()).toBe('/usr/bin/chromium');
  });
});

// R1-108: the image has the file that the check of the recorder starts as a worker thread, and it
// starts with the login prb_recorder only.
describe.each(apps.filter((app) => app === 'recorder'))('recorder image %s', (app) => {
  it('TC-R1-108-117 (image) has the worker thread of the check, no port and no start without its settings', () => {
    const thread = 'node_modules/@prb/drive-config/dist/recorder/check-worker.js';
    expect(run(app, `test -f ${thread} && echo yes`).trim()).toBe('yes');
    expect(run(app, 'node dist/main.js 2>&1; echo "exit $?"').trim().split('\n')).toEqual([
      'Invalid or missing settings: RECORDER_DATABASE_URL, RECORDER_RESERVED_DRIVE_CODES, LOG_LEVEL',
      'exit 1',
    ]);
    const ports = execFileSync(
      'docker',
      ['image', 'inspect', '--format', '{{json .Config.ExposedPorts}}', image(app)],
      { encoding: 'utf8' },
    );
    expect(ports.trim()).toBe('null');
  });
});
