// Makes the guide of 1 drive (R1-144): the walk with a new invented candidate, then the folder
// `<out>/<drive code>` with the pictures and guide.json. guide.json goes in last and in 1 step, so
// the portal never reads a guide that names a picture that is not there.
import { randomBytes, randomInt } from 'node:crypto';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser } from '@playwright/test';
import { GUIDE_FILE, guideFiles, parseGuide, type Guide } from '../lib/guide-format.ts';
import { DEVICE_SCALE, SETS, type Picture } from './camera.ts';
import type { DriveFile } from './drive-file.ts';
import { redact } from './guard.ts';
import { readGeneralTexts } from './texts.ts';
import { walk, type Person, type WalkOptions } from './walk.ts';

export interface MakeGuideOptions extends Pick<
  WalkOptions,
  'beforeCode' | 'codeFor' | 'afterDraft' | 'afterSubmit' | 'log'
> {
  browser: Browser;
  baseUrl: string;
  drive: DriveFile;
  out: string;
  /** Default: a new invented number. A number can have only 1 account. */
  mobile?: string | undefined;
  /** The fixed one-time code of a test server: the guard knows it from the first picture. */
  knownCode?: string | undefined;
  /** The day in the guide. Default: today in India. */
  madeOn?: string | undefined;
}

function newPerson(mobile: string | undefined): Person {
  const number = mobile ?? `98765${String(randomInt(100_000)).padStart(5, '0')}`;
  return {
    mobile: number,
    email: `candidate.${number.slice(-5)}${String(randomInt(1000))}@example.com`,
    // Nobody keeps it: the account of the guide is used 1 time.
    password: `Guide-${randomBytes(15).toString('base64url')}-7q`,
  };
}

async function writeGuide(
  folder: string,
  guide: Guide,
  pictures: readonly Picture[],
): Promise<void> {
  if (parseGuide(guide) === null) throw new Error('The guide does not have the correct form.');
  await mkdir(folder, { recursive: true });
  for (const { shot, bytes } of pictures) await writeFile(join(folder, shot.file), bytes);
  const next = join(folder, `${GUIDE_FILE}.next`);
  await writeFile(next, `${JSON.stringify(guide, null, 2)}\n`);
  await rename(next, join(folder, GUIDE_FILE));
  // The pictures of the guide before this one.
  const used = new Set(guideFiles(guide));
  for (const file of await readdir(folder)) {
    if (file.endsWith('.webp') && !used.has(file)) await rm(join(folder, file));
  }
}

export async function makeGuide(options: MakeGuideOptions): Promise<Guide> {
  const { browser, baseUrl, drive, out } = options;
  const person = newPerson(options.mobile);
  const secrets = [person.password, ...(options.knownCode ? [options.knownCode] : [])];
  const { width, height } = SETS.desktop;
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport: { width, height },
    deviceScaleFactor: DEVICE_SCALE,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  const darkroom = await browser.newContext();
  try {
    const { guide, pictures } = await walk({
      ...options,
      page: await context.newPage(),
      darkroom: await darkroom.newPage(),
      texts: { general: readGeneralTexts(), drive },
      person,
      madeOn:
        options.madeOn ??
        new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
      secrets,
    });
    await writeGuide(join(out, drive.driveCode), guide, pictures);
    return guide;
  } catch (error) {
    // A message of the browser can have a typed value, also in its stack.
    if (error instanceof Error) {
      error.message = redact(error.message, secrets);
      error.stack = redact(error.stack ?? '', secrets);
    }
    throw error;
  } finally {
    await context.close();
    await darkroom.close();
  }
}
