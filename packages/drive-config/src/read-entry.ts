// The subpath `@prb/drive-config/read`: only the read functions for the prb_app login. The API
// items import this subpath, so they do not get the code of `record` (design §16).
export {
  latestConfigVersion,
  listPublicDrives,
  listReadyDrives,
  readConfigVersion,
  withStatementLimit,
} from './read.js';
export type {
  LatestVersionResult,
  PublicReadyDrive,
  ReadVersionResult,
  ReadyDrive,
} from './read.js';
