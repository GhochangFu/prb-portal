// The result of the virus scan of an uploaded file (R1-173). AWS GuardDuty Malware Protection for S3
// scans each new object and writes the result as a tag of the object. Only the exact value
// NO_THREATS_FOUND is clean; a value that we do not know is never clean.

export const SCAN_TAG_KEY = 'GuardDutyMalwareScanStatus';

export type ScanResult =
  | 'clean'
  | 'pending' // no tag: the scan is not finished, or AWS could not write the tag
  | 'threat'
  | 'unsupported' // also a file with a password
  | 'access_denied'
  | 'failed'
  | 'unknown';

const RESULTS: ReadonlyMap<string | undefined, ScanResult> = new Map([
  ['NO_THREATS_FOUND', 'clean'],
  ['THREATS_FOUND', 'threat'],
  ['UNSUPPORTED', 'unsupported'],
  ['ACCESS_DENIED', 'access_denied'],
  ['FAILED', 'failed'],
]);

/** No tag with the key: pending. More than 1 tag with the key, or another value: unknown. */
export function scanResultOf(
  tags: readonly { Key?: string | undefined; Value?: string | undefined }[] | undefined,
): ScanResult {
  const found = (tags ?? []).filter((tag) => tag.Key === SCAN_TAG_KEY);
  if (found.length === 0) return 'pending';
  if (found.length > 1) return 'unknown';
  return RESULTS.get(found[0]?.Value) ?? 'unknown';
}
