// The files of the 1-server installation (R1-140): make-settings.sh makes settings that each service
// accepts, with new secrets, and the Compose file publishes only the ports of the web server.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { loadAuditJobsConfig } from '@prb/audit';
import { loadRecorderSettings } from '@prb/drive-config/recorder';
import { loadNotifyConfig } from '@prb/notify';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { repoRoot } from './paths.js';

const DIR = `${repoRoot}infra/test-server/`;
const INPUT = {
  PORTAL_HOST: 'test.prb.example',
  CONSOLE_HOST: 'console-test.prb.example',
  FILES_BUCKET: 'prb-test-files',
  AUDIT_BUCKET: 'prb-test-audit',
  IMAGE_TAG: '0123456',
  OTP_CODE: '246813',
};
type Env = Record<string, string | undefined>;

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function makeSettings(input: Env, dir = mkdtempSync(join(tmpdir(), 'prb-test-server-'))): string {
  made.push(dir);
  execFileSync('bash', [`${DIR}make-settings.sh`, join(dir, 'settings')], {
    env: { PATH: process.env.PATH, ...input },
    stdio: 'pipe',
  });
  return join(dir, 'settings');
}

function settingsOf(dir: string, name: string): Env {
  return parseEnv(readFileSync(join(dir, `${name}.env`), 'utf8'));
}

type Load = (env: NodeJS.ProcessEnv) => unknown;
async function appLoader(file: string, name: string): Promise<Load> {
  const module = (await import(/* @vite-ignore */ `${repoRoot}${file}`)) as Record<string, Load>;
  const load = module[name];
  if (load === undefined) throw new Error(`no ${name}`);
  return load;
}

interface Service {
  image?: string;
  ports?: string[];
  env_file?: string[];
  profiles?: string[];
}

describe('infra/test-server', () => {
  it('TC-R1-140-01 each service accepts the settings of make-settings.sh in production mode', async () => {
    const dir = makeSettings(INPUT);
    const api = await appLoader('apps/api/src/config.ts', 'loadApiConfig');
    const otp = await appLoader('apps/otp/src/config.ts', 'loadOtpAppConfig');
    expect(api(settingsOf(dir, 'api-candidate'))).toMatchObject({
      nodeEnv: 'production',
      apiGroup: 'candidate',
      trustProxyHops: 1,
      candidate: { otp: { testServerCode: INPUT.OTP_CODE } },
    });
    const admin = api(settingsOf(dir, 'api-admin')) as { staffOtp: object };
    expect(Object.keys(admin.staffOtp)).not.toContain('testServerCode');
    expect(otp(settingsOf(dir, 'otp'))).toMatchObject({
      nodeEnv: 'production',
      portalOrigin: `https://${INPUT.PORTAL_HOST}`,
      otp: { testServerCode: INPUT.OTP_CODE },
    });
    const worker = settingsOf(dir, 'worker');
    expect(loadNotifyConfig(worker)).toMatchObject({ smsAdapter: 'fake', emailAdapter: 'memory' });
    expect(loadAuditJobsConfig(worker).retentionDays).toBe(1);
    expect(loadRecorderSettings(settingsOf(dir, 'recorder')).databaseUrl).toContain('prb_recorder');
  });

  it('TC-R1-173-23 the admin group of the test server says that it has no virus scan', async () => {
    const dir = makeSettings(INPUT);
    const settings = settingsOf(dir, 'api-admin');
    expect(settings.FILES_SCAN).toBe('off');
    const api = await appLoader('apps/api/src/config.ts', 'loadApiConfig');
    expect(api(settings)).toMatchObject({ helpdesk: { filesScan: 'off' } });
    for (const name of ['api-candidate', 'otp', 'worker', 'portal', 'console']) {
      expect(settingsOf(dir, name).FILES_SCAN, name).toBeUndefined();
    }
  });

  it('TC-R1-140-02 the shared keys are equal, and the secrets are new at each run', () => {
    const dir = makeSettings(INPUT);
    const [candidate, admin, otp, worker] = ['api-candidate', 'api-admin', 'otp', 'worker'].map(
      (name) => settingsOf(dir, name),
    );
    for (const name of ['OTP_HMAC_KEY', 'NOTIFY_JOB_KEY']) {
      expect(new Set([candidate, admin, otp, worker].map((env) => env?.[name])).size).toBe(1);
    }
    expect(candidate?.BOT_CHECK_HMAC_KEY).toBe(otp?.BOT_CHECK_HMAC_KEY);
    expect(candidate?.AADHAAR_ENC_KEYS).toBe(admin?.AADHAAR_ENC_KEYS);
    const second = settingsOf(makeSettings(INPUT), 'api-candidate');
    for (const name of ['OTP_HMAC_KEY', 'SESSION_HMAC_KEY', 'CENTRAL_DATABASE_URL']) {
      expect(second[name]).not.toBe(candidate?.[name]);
    }
  });

  it('TC-R1-140-03 only the owner can read the settings, and a second run does not replace them', () => {
    const parent = mkdtempSync(join(tmpdir(), 'prb-test-server-'));
    const dir = makeSettings(INPUT, parent);
    expect(statSync(dir).mode & 0o077).toBe(0);
    for (const file of readdirSync(dir)) expect(statSync(join(dir, file)).mode & 0o077).toBe(0);
    const before = readFileSync(join(dir, 'otp.env'), 'utf8');
    expect(() => makeSettings(INPUT, parent)).toThrow();
    expect(readFileSync(join(dir, 'otp.env'), 'utf8')).toBe(before);
  });

  it('TC-R1-140-04 a missing or bad input stops the script before it writes', () => {
    const bad: Env[] = [
      ...Object.keys(INPUT).map((name) => ({ ...INPUT, [name]: undefined })),
      { ...INPUT, PORTAL_HOST: 'https://test.prb.example' },
      { ...INPUT, PORTAL_HOST: 'prb.example' },
      { ...INPUT, OTP_CODE: '12345' },
      { ...INPUT, FILES_BUCKET: 'a b' },
    ];
    for (const input of bad) {
      const parent = mkdtempSync(join(tmpdir(), 'prb-test-server-'));
      expect(() => makeSettings(input, parent)).toThrow();
      expect(readdirSync(parent)).toEqual([]);
    }
  });

  it('TC-R1-140-05 only the web server has public ports, and no long-running service gets the owner login', () => {
    const compose = parse(readFileSync(`${DIR}docker-compose.yml`, 'utf8')) as {
      services: Record<string, Service>;
    };
    const open = Object.entries(compose.services).filter(([, s]) => (s.ports ?? []).length > 0);
    expect(open.map(([name]) => name)).toEqual(['web']);
    expect(compose.services.web?.ports).toEqual(['80:80', '443:443']);
    const withTools = Object.entries(compose.services).filter(([, s]) =>
      (s.env_file ?? []).some((file) => file.includes('tools.env')),
    );
    expect(withTools.map(([name]) => name)).toEqual(['tools']);
    expect(compose.services.tools?.profiles).toEqual(['tools']);
  });

  it('TC-R1-140-06 the web server sends each path to its service', () => {
    const text = readFileSync(`${DIR}Caddyfile`, 'utf8').replace(/\s+/g, ' ');
    for (const rule of [
      'handle /candidate/v1/otp/* { reverse_proxy otp:3100 }',
      'handle /candidate/v1/* { reverse_proxy api-candidate:3000 }',
      'handle { reverse_proxy portal:3000 }',
      'handle /admin/v1/* { reverse_proxy api-admin:3000 }',
      'handle { reverse_proxy console:3000 }',
    ]) {
      expect(text).toContain(rule);
    }
    expect(text.match(/handle \/health \{ respond 404 \}/g)).toHaveLength(2);
  });

  it('TC-R1-144-23 the portal reads the guides from a folder that it cannot change', () => {
    const { services } = parse(readFileSync(`${DIR}docker-compose.yml`, 'utf8')) as {
      services: Record<string, { volumes?: string[] }>;
    };
    expect(services.portal?.volumes).toEqual(['./guides:/guides:ro']);
    for (const [name, { volumes = [] }] of Object.entries(services)) {
      if (name !== 'portal') expect(volumes.join(' '), name).not.toContain('guides');
    }
    expect(settingsOf(makeSettings(INPUT), 'portal').GUIDES_DIR).toBe('/guides');
    const runbook = readFileSync(`${DIR}README.md`, 'utf8');
    for (const text of ['guide/cli.ts', 'GUIDE_OTP_CODE', '--check', 'GUIDES_DIR=/guides']) {
      expect(runbook).toContain(text);
    }
  });

  it('TC-R1-151-30 the setting that shows Bengali is off here and is in the documents', () => {
    expect(settingsOf(makeSettings(INPUT), 'portal').PORTAL_BENGALI).toBe('0');
    expect(readFileSync(`${DIR}README.md`, 'utf8')).toContain('PORTAL_BENGALI=1');
    const root = (name: string): string => readFileSync(`${repoRoot}${name}`, 'utf8');
    expect(root('README.md')).toMatch(/^\| `PORTAL_BENGALI` +\|/m);
    expect(root('.env.example')).toContain('\n# PORTAL_BENGALI=0\n');
  });
});
