// The read of the guides "How to apply" (R1-144): GUIDES_DIR/<drive code>/guide.json and its
// pictures. The folder is not in git, and the portal only reads it. A path has only a checked drive
// code and a file name of the checked guide.json. The folder of the drive and its files are no
// symbolic links. A guide that is not correct is the same as no guide, with 1 log line for each
// state of the file. The line has no path and no part of the file.
import 'server-only';
import { constants, type Stats } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { logFailureCode } from './failure-log.server';
import { GUIDE_FILE, type Guide, guideFiles, isGuideDriveCode, parseGuide } from './guide-format';
import { guidesDir } from './portal-env';

/** The highest size of guide.json and of 1 picture, in bytes. */
const MAX_BYTES = 2_000_000;

/** An error with a code for the log. */
class GuideError extends Error {}

/**
 * The guide of a drive at a state of its file. 1 entry for each drive with a file. `again`: the
 * system refused the file (permissions, too many open files), so the next load reads it again.
 */
const known = new Map<string, { stamp: string; guide: Guide | null; again: boolean }>();

/** The folder of the drive, or `null` for no setting and for a code with a wrong form. */
function folderOf(driveCode: string): string | null {
  const dir = guidesDir();
  if (dir === undefined || !isGuideDriveCode(driveCode)) return null;
  return join(/* turbopackIgnore: true */ dir, driveCode);
}

/** The state of the path itself: a symbolic link is not followed. `null`: nothing is there. */
async function stateOf(path: string): Promise<Stats | null> {
  try {
    return await lstat(/* turbopackIgnore: true */ path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
}

/** The bytes of a normal file that is not too large. */
async function bytesOf(path: string): Promise<Buffer<ArrayBuffer>> {
  // O_NONBLOCK: the open of a pipe does not wait.
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
  const file = await open(/* turbopackIgnore: true */ path, flags);
  try {
    const state = await file.stat();
    if (!state.isFile()) throw new GuideError('guide_not_a_file');
    if (state.size > MAX_BYTES) throw new GuideError('guide_too_large');
    return await file.readFile();
  } finally {
    await file.close();
  }
}

async function readGuide(folder: string, driveCode: string): Promise<Guide> {
  const text = (await bytesOf(join(/* turbopackIgnore: true */ folder, GUIDE_FILE))).toString();
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new GuideError('guide_not_json');
  }
  const guide = parseGuide(value);
  if (guide === null) throw new GuideError('guide_wrong_format');
  if (guide.driveCode !== driveCode) throw new GuideError('guide_wrong_drive');
  return guide;
}

/**
 * The guide of the drive, or `null` when it has none. Call it only for a published drive: this
 * function does not know the drives. A new file serves with no new start of the portal.
 */
export async function loadGuide(driveCode: string): Promise<Guide | null> {
  const folder = folderOf(driveCode);
  if (folder === null) return null;
  let stamp = 'not_readable';
  try {
    const folderState = await stateOf(folder);
    if (folderState === null) return null;
    const file = await stateOf(join(/* turbopackIgnore: true */ folder, GUIDE_FILE));
    if (file === null) return null;
    stamp = [folder, folderState.ino, file.ino, file.mtimeMs, file.size].join(':');
    const last = known.get(driveCode);
    if (last?.stamp === stamp && !last.again) return last.guide;
    if (!folderState.isDirectory()) throw new GuideError('guide_not_a_folder');
    const guide = await readGuide(folder, driveCode);
    known.set(driveCode, { stamp, guide, again: false });
    return guide;
  } catch (error) {
    if (known.get(driveCode)?.stamp !== stamp) {
      const code = error instanceof GuideError ? error.message : 'guide_not_readable';
      logFailureCode('guide_unreadable', code, { driveCode });
    }
    known.set(driveCode, { stamp, guide: null, again: !(error instanceof GuideError) });
    return null;
  }
}

/**
 * The drives of the list that have a correct guide (R1-150). loadGuide keeps each guide in memory, so
 * a list only reads the state of the files. A damaged guide is not in the answer.
 */
export async function drivesWithGuide(driveCodes: readonly string[]): Promise<ReadonlySet<string>> {
  const guides = await Promise.all(driveCodes.map(loadGuide));
  return new Set(driveCodes.filter((_, index) => (guides[index] ?? null) !== null));
}

/** The bytes of a picture that the guide names, or `null`. */
export async function loadGuidePicture(
  driveCode: string,
  file: string,
): Promise<Buffer<ArrayBuffer> | null> {
  const guide = await loadGuide(driveCode);
  const folder = folderOf(driveCode);
  if (guide === null || folder === null || !guideFiles(guide).includes(file)) return null;
  try {
    return await bytesOf(join(/* turbopackIgnore: true */ folder, file));
  } catch (error) {
    const code = error instanceof GuideError ? error.message : 'guide_not_readable';
    logFailureCode('guide_picture_unreadable', code, { driveCode });
    return null;
  }
}
