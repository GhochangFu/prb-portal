// R1-172: the settings of the documents of an earlier application. REUSE_DOCUMENTS_DRIVES: the codes
// of the drives that offer them, separated by commas; empty: no drive. REUSE_DOCUMENTS_NEVER: more
// document IDs that are always new. Server settings, not a part of a drive version: a change works
// after a restart of the API, also for a draft that exists. A bad value stops the start.
import { ConfigError } from '@prb/config';
import { DRIVE_CODE_PATTERN } from '@prb/drives';

export interface ReuseConfig {
  drives: ReadonlySet<string>;
  never: ReadonlySet<string>;
}

// The No Objection Certificate is always new (owner decision 4), for each value of the setting.
const ALWAYS_NEW = ['noc_certificate'];
const DOCUMENT_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

// The entries of a list, without the spaces around them. No value: an empty list.
function listOf(value: string | undefined): string[] {
  return value === undefined || value.trim() === ''
    ? []
    : value.split(',').map((entry) => entry.trim());
}

/** Throws ConfigError with the names of the bad settings, never with a value. */
export function loadReuseConfig(env: NodeJS.ProcessEnv): ReuseConfig {
  const drives = listOf(env.REUSE_DOCUMENTS_DRIVES);
  const never = listOf(env.REUSE_DOCUMENTS_NEVER);
  const bad: string[] = [];
  if (!drives.every((code) => DRIVE_CODE_PATTERN.test(code))) bad.push('REUSE_DOCUMENTS_DRIVES');
  if (!never.every((id) => DOCUMENT_ID_PATTERN.test(id))) bad.push('REUSE_DOCUMENTS_NEVER');
  if (bad.length > 0) throw new ConfigError(bad);
  return { drives: new Set(drives), never: new Set([...ALWAYS_NEW, ...never]) };
}
