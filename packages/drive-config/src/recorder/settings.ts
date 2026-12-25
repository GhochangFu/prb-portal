// The settings of the recorder (R1-108): the login prb_recorder and the reserved drive codes. A bad
// setting gives a ConfigError with the names only, never a value (design §16).
import { parseConnectionUrl } from '@prb/audit';
import { ConfigError, isExampleSecret } from '@prb/config';
import { DRIVE_CODE_PATTERN } from '@prb/drives';

export interface RecorderSettings {
  databaseUrl: string;
  /** The codes that the technical team makes from files: no draft of them is recorded. */
  reservedDriveCodes: ReadonlySet<string>;
}

/** The URL of a PostgreSQL server that this environment can use, or `null`. */
function databaseUrlOf(env: NodeJS.ProcessEnv): string | null {
  const value = env.RECORDER_DATABASE_URL;
  if (value === undefined || !URL.canParse(value)) {
    return null;
  }
  const url = new URL(value);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname === '') {
    return null;
  }
  try {
    // The example password of the repository is only for development and test (R1-35).
    return isExampleSecret(env, parseConnectionUrl(value).password) ? null : value;
  } catch {
    // The message of the parser can hold a part of the URL.
    return null;
  }
}

/** The drive codes of a list with commas. An empty text is an empty list. `null`: a wrong code. */
function driveCodesOf(value: string | undefined): ReadonlySet<string> | null {
  if (value === undefined) {
    return null;
  }
  const codes = value === '' ? [] : value.split(',').map((code) => code.trim());
  return codes.every((code) => DRIVE_CODE_PATTERN.test(code)) ? new Set(codes) : null;
}

/** The checked settings. Throws a ConfigError with the names of the wrong settings. */
export function loadRecorderSettings(env: NodeJS.ProcessEnv): RecorderSettings {
  // The owner login must not be in this process at all, also not with an empty value (R20).
  if (env.MIGRATION_DATABASE_URL !== undefined) {
    throw new ConfigError(['MIGRATION_DATABASE_URL']);
  }
  const databaseUrl = databaseUrlOf(env);
  // An absent list is a setting that somebody forgot; an empty one is a decision.
  const reservedDriveCodes = driveCodesOf(env.RECORDER_RESERVED_DRIVE_CODES);
  if (databaseUrl === null || reservedDriveCodes === null) {
    throw new ConfigError([
      ...(databaseUrl === null ? ['RECORDER_DATABASE_URL'] : []),
      ...(reservedDriveCodes === null ? ['RECORDER_RESERVED_DRIVE_CODES'] : []),
    ]);
  }
  return { databaseUrl, reservedDriveCodes };
}
