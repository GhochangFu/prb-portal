// Reads the files of 1 drive version from the drives root: the configuration, its candidate file
// and the open point list. The file rule runs before any read, and no file outside the real path
// of the root is read (a symbolic link that points outside gives invalid_file_name).
import { open, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRIVE_LIMITS } from '@prb/drives';
import type { AreaCodes } from '@prb/drives';
import { parseMastersFile } from '@prb/profile';

/** The folder `drives/` of the repository. */
export const DEFAULT_DRIVES_ROOT: string = fileURLToPath(
  new URL('../../../drives/', import.meta.url),
);

/** The file `masters/v1.json` of the repository (R1-87 planner decision P3). */
export const DEFAULT_MASTERS_FILE: string = fileURLToPath(
  new URL('../../../masters/v1.json', import.meta.url),
);

/**
 * The district and subdivision codes of a masters file (parseMastersFile of @prb/profile; rows
 * that are not active are in the sets). `null`: the file is missing or the loader refuses it.
 */
export async function readAreaCodes(file: string): Promise<AreaCodes | null> {
  try {
    const lists = parseMastersFile(await readFile(file, 'utf8'));
    return {
      districts: new Set(lists.district.map((row) => row.code)),
      subdivisions: new Set(lists.subdivision.map((row) => row.code)),
    };
  } catch {
    return null;
  }
}

export interface DriveFileSet {
  /** `<root>/<folder>/v<n>.json` */
  configPath: string;
  config: Uint8Array;
  /** `null`: no candidate file. */
  candidates: Uint8Array | null;
  /** `null`: no `open-points.json`. */
  openPoints: Uint8Array | null;
}

export type DriveFilesResult =
  { ok: true; files: DriveFileSet } | { ok: false; code: 'invalid_file_name' | 'file_not_found' };

const CONFIG_NAME = /^v[1-9][0-9]{0,5}\.json$/;

/** 1 byte more than the limit: the loader then sees that the file is too large. */
const READ_LIMITS = {
  config: DRIVE_LIMITS.configBytes + 1,
  candidates: DRIVE_LIMITS.candidateBytes + 1,
  openPoints: DRIVE_LIMITS.openPointBytes + 1,
};

class OutsideRoot extends Error {}

function isNotFound(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR' || error.code === 'ELOOP')
  );
}

/** The real path, or `null` when the file does not exist. */
async function realPathOf(path: string): Promise<string | null> {
  try {
    return await realpath(path);
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }
    throw error;
  }
}

/** At most `max` bytes of a regular file; `null` when it is not a regular file. */
async function readLimited(path: string, max: number): Promise<Uint8Array | null> {
  const handle = await open(path, 'r');
  try {
    if (!(await handle.stat()).isFile()) {
      return null;
    }
    const buffer = new Uint8Array(max);
    let length = 0;
    while (length < max) {
      const { bytesRead } = await handle.read(buffer, length, max - length, null);
      if (bytesRead === 0) {
        break;
      }
      length += bytesRead;
    }
    return buffer.slice(0, length);
  } finally {
    await handle.close();
  }
}

/**
 * The bytes of a file whose real path is inside the real root; `null` when it does not exist.
 * Throws OutsideRoot for a file outside the root.
 */
async function readInside(path: string, realRoot: string, max: number): Promise<Uint8Array | null> {
  const real = await realPathOf(path);
  if (real === null) {
    return null;
  }
  if (!real.startsWith(realRoot.endsWith(sep) ? realRoot : `${realRoot}${sep}`)) {
    throw new OutsideRoot();
  }
  return readLimited(real, max);
}

export type OpenPointListResult =
  | { ok: true; bytes: Uint8Array | null }
  | { ok: false; code: 'invalid_file_name' | 'file_not_found' };

/**
 * Reads `<root>/open-points.json` (`bytes` `null`: no file). `file_not_found`: the root does not
 * exist.
 */
export async function readOpenPointList(root: string): Promise<OpenPointListResult> {
  const rootPath = resolve(root);
  const realRoot = await realPathOf(rootPath);
  if (realRoot === null) {
    return { ok: false, code: 'file_not_found' };
  }
  try {
    const bytes = await readInside(
      join(rootPath, 'open-points.json'),
      realRoot,
      READ_LIMITS.openPoints,
    );
    return { ok: true, bytes };
  } catch (error) {
    if (error instanceof OutsideRoot) {
      return { ok: false, code: 'invalid_file_name' };
    }
    throw error;
  }
}

/** The 2 segments `<folder>/v<n>.json` of the path relative to the root, or `null`. */
function segmentsOf(file: string, root: string): [string, string] | null {
  const path = relative(root, file);
  if (isAbsolute(path)) {
    return null;
  }
  const parts = path.split(sep);
  const [folder, name] = parts;
  if (
    parts.length !== 2 ||
    folder === undefined ||
    name === undefined ||
    folder === '' ||
    folder === '.' ||
    folder === '..' ||
    !CONFIG_NAME.test(name)
  ) {
    return null;
  }
  return [folder, name];
}

/**
 * Reads the configuration file `file` (`<root>/<folder>/v<n>.json`), its candidate file
 * `v<n>.candidates.json` and `<root>/open-points.json`. A path that is not absolute is resolved
 * against the current folder.
 */
export async function readDriveFiles(file: string, root: string): Promise<DriveFilesResult> {
  const rootPath = resolve(root);
  const segments = segmentsOf(resolve(file), rootPath);
  if (segments === null) {
    return { ok: false, code: 'invalid_file_name' };
  }
  const [folder, name] = segments;
  const configPath = join(rootPath, folder, name);
  const realRoot = await realPathOf(rootPath);
  if (realRoot === null) {
    return { ok: false, code: 'file_not_found' };
  }
  try {
    const config = await readInside(configPath, realRoot, READ_LIMITS.config);
    if (config === null) {
      return { ok: false, code: 'file_not_found' };
    }
    const candidates = await readInside(
      join(rootPath, folder, name.replace(/\.json$/, '.candidates.json')),
      realRoot,
      READ_LIMITS.candidates,
    );
    const openPoints = await readInside(
      join(rootPath, 'open-points.json'),
      realRoot,
      READ_LIMITS.openPoints,
    );
    return { ok: true, files: { configPath, config, candidates, openPoints } };
  } catch (error) {
    if (error instanceof OutsideRoot) {
      return { ok: false, code: 'invalid_file_name' };
    }
    throw error;
  }
}
