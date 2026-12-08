import { readFileSync } from 'node:fs';

/** The folder `drives/` of the repository. */
export const DRIVES_ROOT = new URL('../../../../drives/', import.meta.url);

/** The path of a file of `drives/` as the loader gets it, for example `drives/kp_cons_2024/v1.json`. */
export function drivePath(code: string, name = 'v1.json'): string {
  return `drives/${code}/${name}`;
}

/** The bytes of a committed file of `drives/`. */
export function driveBytes(code: string, name = 'v1.json'): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`${code}/${name}`, DRIVES_ROOT)));
}

/** The text of a committed file of `drives/`. */
export function driveText(code: string, name = 'v1.json'): string {
  return readFileSync(new URL(`${code}/${name}`, DRIVES_ROOT), 'utf8');
}

/** The bytes of a committed file at the root of `drives/`, for example `open-points.json`. */
export function rootBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(name, DRIVES_ROOT)));
}
