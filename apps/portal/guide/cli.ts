// The command of the guide script (R1-144). See "The guide How to apply" in the README.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { parsePublicAdvertisementsResponse } from '@prb/eligibility';
import { GUIDE_FILE, guideFiles, parseGuide } from '../lib/guide-format.ts';
import { readArgs, USAGE, type CheckOptions, type MakeOptions } from './args.ts';
import { checkGuide } from './check.ts';
import { parseDriveFile } from './drive-file.ts';
import { redact } from './guard.ts';
import { makeGuide } from './make-guide.ts';

const WAIT_MS = 15_000;

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return undefined;
  }
}

async function publishedVersion({
  baseUrl,
  drive,
}: CheckOptions): Promise<number | 'no_version' | null> {
  const response = await fetch(`${baseUrl}/candidate/v1/public/advertisements`, {
    signal: AbortSignal.timeout(WAIT_MS),
  });
  if (!response.ok) throw new Error(`The server gives ${String(response.status)}.`);
  const body = parsePublicAdvertisementsResponse(await response.json());
  if (body === null) throw new Error('The answer of the server has a wrong form.');
  const item = body.advertisements.find(({ driveCode }) => driveCode === drive);
  return item === undefined ? null : (item.configVersion ?? 'no_version');
}

async function check(options: CheckOptions): Promise<number> {
  const guide = parseGuide(await readJson(join(options.out, options.drive, GUIDE_FILE)));
  const result = checkGuide(
    options.drive,
    guide?.driveCode === options.drive ? guide.configVersion : null,
    await publishedVersion(options),
  );
  say(result.text);
  return result.exitCode;
}

async function make({ baseUrl, driveFile, out, code, mobile }: MakeOptions): Promise<number> {
  const read = parseDriveFile(await readJson(driveFile));
  if (!read.ok) {
    say(`The drive file is not correct.\n${read.message}`);
    return 2;
  }
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    const guide = await makeGuide({
      browser,
      baseUrl,
      drive: read.file,
      out,
      mobile,
      knownCode: code,
      codeFor: () => Promise.resolve(code),
      log: say,
    });
    say(
      `${guide.driveCode}: ${String(guide.steps.length)} screens, ${String(guideFiles(guide).length)} pictures, version ${String(guide.configVersion)}.`,
    );
    return 0;
  } finally {
    await browser.close();
  }
}

const args = readArgs(process.argv.slice(2), process.env);
if (!args.ok) {
  say(`${args.message}\n\n${USAGE}`);
  process.exitCode = 2;
} else {
  const { options } = args;
  try {
    process.exitCode = await (options.mode === 'check' ? check(options) : make(options));
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    say(redact(text, options.mode === 'make' ? [options.code] : []));
    process.exitCode = 2;
  }
}
