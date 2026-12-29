// The answer of `--check` (R1-144): is the guide of the same version as the published drive?
export interface CheckResult {
  /** 0: the same version. 1: another version. 2: no guide or no published drive. */
  exitCode: 0 | 1 | 2;
  text: string;
}

export function checkGuide(
  drive: string,
  guideVersion: number | null,
  /** `null`: no published drive. `no_version`: a server before R1-144 does not give the version. */
  publishedVersion: number | 'no_version' | null,
): CheckResult {
  if (guideVersion === null) return { exitCode: 2, text: `${drive}: there is no correct guide.` };
  if (publishedVersion === null) {
    return { exitCode: 2, text: `${drive}: the server has no published version of this drive.` };
  }
  if (publishedVersion === 'no_version') {
    return { exitCode: 2, text: `${drive}: the server does not give the version of this drive.` };
  }
  const versions = `the guide has version ${String(guideVersion)}, the published version is ${String(publishedVersion)}.`;
  return guideVersion === publishedVersion
    ? { exitCode: 0, text: `${drive}: ${versions}` }
    : { exitCode: 1, text: `${drive}: make the guide again: ${versions}` };
}
