// R1-144: the read of a guide folder and the route of its pictures.
import { mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkStart } from '../lib/start-check.js';
import { adAt, testAd } from './advertisement-fixtures.js';
import { GUIDE_CODE, guideJson, guidesCopy, writeGuide } from './guide-fixtures.js';
import { C1 } from './public-drives-fixtures.js';

vi.mock('../lib/public-drives.server.js', () => ({ loadAdvertisement: vi.fn() }));
// The system refuses the open of a file, for example because of its permissions.
const system = vi.hoisted(() => ({ refuses: false }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const open: typeof real.open = (...args) =>
    system.refuses
      ? Promise.reject(Object.assign(new Error('EACCES'), { code: 'EACCES' }))
      : real.open(...args);
  return { ...real, open };
});

const { loadGuide } = await import('../lib/guides.server.js');
const { guidePictureResponse } = await import('../lib/guide-picture.server.js');
const loadAdvertisement = vi.mocked(
  (await import('../lib/public-drives.server.js')).loadAdvertisement,
);

const PICTURE = guideJson().steps[0]?.shots.desktop.file ?? '';

let dir: string;
let lines: string[];

const picture = (file: string, code = GUIDE_CODE): Promise<Response> =>
  guidePictureResponse(Promise.resolve({ code, file }));

beforeEach(() => {
  dir = guidesCopy();
  vi.stubEnv('GUIDES_DIR', dir);
  lines = [];
  system.refuses = false;
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    lines.push(String(chunk));
    return true;
  });
  loadAdvertisement.mockResolvedValue({
    status: 'ok',
    advertisement: adAt(testAd({ driveCode: GUIDE_CODE }), C1),
    nowMs: Date.parse(C1),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('the read of a guide', () => {
  it('TC-R1-144-02 the guide of the drive, and a new guide with no new start', async () => {
    expect(await loadGuide(GUIDE_CODE)).toEqual(guideJson());
    writeGuide(dir, { ...guideJson(), configVersion: 12 });
    expect((await loadGuide(GUIDE_CODE))?.configVersion).toBe(12);
    rmSync(join(dir, GUIDE_CODE), { recursive: true });
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    expect(lines).toEqual([]);
  });

  it('TC-R1-144-02 no setting, no folder and a wrong code: no guide and no log line', async () => {
    for (const code of ['t_none', '', '.', '..', `../${GUIDE_CODE}`, 'T_GUIDE', '__proto__']) {
      expect(await loadGuide(code), code).toBeNull();
    }
    vi.stubEnv('GUIDES_DIR', undefined);
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    vi.stubEnv('GUIDES_DIR', join(dir, 'none'));
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    expect(lines).toEqual([]);
  });

  it.each<[string, () => void, string]>([
    [
      'text that is not JSON',
      () => {
        writeGuide(dir, '{"SECRET');
      },
      'guide_not_json',
    ],
    [
      'a wrong form',
      () => {
        writeGuide(dir, { ...guideJson(), SECRET: 1 });
      },
      'guide_wrong_format',
    ],
    [
      'the guide of another drive',
      () => {
        writeGuide(dir, { ...guideJson(), driveCode: 't_other' });
      },
      'guide_wrong_drive',
    ],
    [
      'a file that is too large',
      () => {
        writeGuide(dir, ' '.repeat(2_000_001));
      },
      'guide_too_large',
    ],
    [
      'a folder in the place of the file',
      () => {
        rmSync(join(dir, GUIDE_CODE, 'guide.json'));
        mkdirSync(join(dir, GUIDE_CODE, 'guide.json'));
      },
      'guide_not_a_file',
    ],
  ])('TC-R1-144-02 %s: no guide, and 1 log line', async (_name, change, code) => {
    change();
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '')).toStrictEqual({
      time: expect.any(String) as string,
      event: 'guide_unreadable',
      driveCode: GUIDE_CODE,
      code,
    });
    expect(lines[0]).not.toContain('SECRET');
    expect(lines[0]).not.toContain(dir);
  });

  it('TC-R1-144-02 a file that the system refuses for some time: the guide comes back', async () => {
    system.refuses = true;
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('guide_not_readable');
    // A new permission does not change the file.
    system.refuses = false;
    expect(await loadGuide(GUIDE_CODE)).toEqual(guideJson());
    expect(lines).toHaveLength(1);
  });

  it('TC-R1-144-02 a symbolic link is refused: the folder and the file', async () => {
    renameSync(join(dir, GUIDE_CODE), join(dir, 'real'));
    symlinkSync(join(dir, 'real'), join(dir, GUIDE_CODE));
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    rmSync(join(dir, GUIDE_CODE));
    mkdirSync(join(dir, GUIDE_CODE));
    symlinkSync(join(dir, 'real/guide.json'), join(dir, GUIDE_CODE, 'guide.json'));
    expect(await loadGuide(GUIDE_CODE)).toBeNull();
    expect(lines.length).toBeGreaterThan(0);
  });
});

describe('the pictures of a guide', () => {
  it('TC-R1-144-03 a picture of the list, with its type, its size and its cache', async () => {
    for (const step of guideJson().steps) {
      for (const shot of [step.shots.desktop, step.shots.phone]) {
        const file = shot?.file ?? '';
        const res = await picture(file);
        const bytes = readFileSync(join(dir, GUIDE_CODE, file));
        expect(res.status).toBe(200);
        expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
        expect(res.headers.get('content-type')).toBe('image/webp');
        expect(res.headers.get('content-length')).toBe(String(bytes.length));
        expect(res.headers.get('cache-control')).toBe('public, max-age=86400');
      }
    }
  });

  it('TC-R1-144-03 each other name gives 404', async () => {
    writeFileSync(join(dir, GUIDE_CODE, 'other.webp'), 'x');
    for (const file of [
      'guide.json',
      'other.webp',
      `../${GUIDE_CODE}/${PICTURE}`,
      `..%2f${PICTURE}`,
      '..',
      '',
      `${PICTURE}/`,
    ]) {
      expect((await picture(file)).status, file).toBe(404);
    }
    expect((await picture(PICTURE, '..')).status).toBe(404);
  });

  it('TC-R1-144-03 a picture that is a link, is missing or is too large gives 404', async () => {
    const path = join(dir, GUIDE_CODE, PICTURE);
    writeFileSync(join(dir, 'secret'), 'SECRET');
    rmSync(path);
    expect((await picture(PICTURE)).status).toBe(404);
    symlinkSync(join(dir, 'secret'), path);
    expect((await picture(PICTURE)).status).toBe(404);
    rmSync(path);
    writeFileSync(path, Buffer.alloc(2_000_001));
    expect((await picture(PICTURE)).status).toBe(404);
  });

  it('TC-R1-144-04 a drive that is not published has no pictures', async () => {
    loadAdvertisement.mockResolvedValue({ status: 'not_found' });
    const missing = await picture(PICTURE);
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
    loadAdvertisement.mockResolvedValue({ status: 'unavailable' });
    const later = await picture(PICTURE);
    expect(later.status).toBe(503);
    expect(later.headers.get('cache-control')).toBe('no-store');
  });
});

describe('the setting GUIDES_DIR', () => {
  it('TC-R1-144-05 a relative path stops the start; no value is correct', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    checkStart();
    vi.stubEnv('GUIDES_DIR', undefined);
    checkStart();
    expect(exit).not.toHaveBeenCalled();
    for (const value of ['guides', './guides', '']) {
      vi.stubEnv('GUIDES_DIR', value);
      checkStart();
    }
    expect(exit).toHaveBeenCalledTimes(3);
    expect(write).toHaveBeenLastCalledWith(
      'portal: the server does not start: GUIDES_DIR must be an absolute path\n',
    );
  });
});
