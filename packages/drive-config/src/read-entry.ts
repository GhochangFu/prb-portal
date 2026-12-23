// The subpath `@prb/drive-config/read`: only the read functions for the prb_app login. The API
// items import this subpath, so they do not get the code of `record` (design §16).
export { latestConfigVersion, listReadyDrives, readConfigVersion } from './read.js';
export type { LatestVersionResult, ReadVersionResult, ReadyDrive } from './read.js';
// R1-107: the versions whose rules name an area code.
export { listVersionsOfArea } from './area-use.js';
export type { AreaVersionUse } from './area-use.js';
