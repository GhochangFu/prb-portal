// The candidate profile (R1-12): the field rules, the Aadhaar check, the Aadhaar encryption and the
// masters.
export * from './rules/index.js';
// The key ring and the encryption. The function that gives a key of the ring (ringKey) is not
// exported: only the code of this package can get a key.
export {
  AADHAAR_KEY_BYTES,
  AADHAAR_KEY_ID_PATTERN,
  AadhaarKeyRing,
  createAadhaarKeyRing,
  loadAadhaarKeyRing,
} from './aadhaar/key-ring.js';
export {
  AADHAAR_CIPHERTEXT_BYTES,
  AadhaarCryptoError,
  decryptAadhaar,
  encryptAadhaar,
} from './aadhaar/crypto.js';
export type { AadhaarCipherText, AadhaarCryptoErrorCode } from './aadhaar/crypto.js';
// The masters: the read functions, the checks of an address, the loader and the lock.
export {
  MASTERS_LOCK,
  checkAddressMasters,
  checkStateMaster,
  listAreaMasters,
  listDistricts,
  listPoliceStationsOfDistrict,
  listStates,
  lockMastersShared,
} from './masters/store.js';
export type { AreaMasters, MasterItem } from './masters/store.js';
export { MasterLoadError, loadMasters, parseMastersFile } from './masters/loader.js';
export type {
  MasterFileRow,
  MasterLists,
  MasterLoadErrorCode,
  MasterLoadResult,
} from './masters/loader.js';
// The console functions of the masters (R1-107): the lists, the changes and the export.
export {
  MASTER_LISTS,
  MASTER_VERSION_PATTERN,
  isMasterList,
  isMasterVersion,
  parentListOf,
  tableOfList,
} from './masters/lists.js';
export type { MasterList, MasterRef, MasterRow } from './masters/lists.js';
export { MasterChangeError, MasterStateRefused } from './masters/errors.js';
export type { MasterChangeErrorCode } from './masters/errors.js';
export { listMasterRows, readMasterDetail } from './masters/browse.js';
export type { MasterCount, MasterDetail, MasterListQuery, MasterPage } from './masters/browse.js';
export {
  addMasterRow,
  renameMasterRow,
  setMasterActive,
  setPoliceStationUnit,
} from './masters/manage.js';
export type { MasterChange } from './masters/manage.js';
export { exportMastersText } from './masters/export.js';
export { runProfileCli } from './run-cli.js';
// The profile row, the masters of a stored address, the write of a section and the profile view.
export {
  parentNamesStatement,
  readAddressMasters,
  readParentNames,
  readProfileRow,
  readResidenceState,
  readStateMaster,
  writeSection,
} from './profile/store.js';
export type {
  AddressMasters,
  MasterView,
  ParentNames,
  ProfileRow,
  SectionChange,
  StoredProfileRow,
} from './profile/store.js';
export { sectionDiff } from './profile/changes.js';
export type { SectionDiff } from './profile/changes.js';
export { buildProfileView } from './profile/view.js';
export type { AadhaarView, AddressView, ProfileView, SectionName } from './profile/view.js';
