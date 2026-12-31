// The entry ./test-support of @prb/documents: the fake renderer and the fixtures.
export { createFakeRenderer } from './fake-renderer.js';
export type { FakeRenderer } from './fake-renderer.js';
export {
  A1,
  A10,
  A11,
  SEED_DRIVE_FILE,
  T1,
  seedImages,
  seedSubmittedApplication,
  viewA1,
  viewA10,
} from './seed.js';
export type { SeedPerson, SeedImages, SeedOptions, SeedWorld } from './seed.js';
export {
  F1,
  F2,
  F3,
  F4,
  F4B,
  FT1,
  H1,
  H2,
  H3,
  K1,
  K2,
  LEGACY_DRIVE_FILE,
  T2,
  legacyDrive,
  legacyDriveEdit,
  legacySeedOptions,
  legacyView,
} from './legacy-seed.js';
export type { LegacyCandidate } from './legacy-seed.js';
export {
  E1,
  E2,
  E3,
  E4,
  EFR_FIELDS,
  ELONG,
  EMAX,
  EMAXB,
  FT_EFR,
  H4,
  MAX_FIELDS,
  MAX_LABEL,
  PDF_EFR,
  efrDrive,
  efrDriveEdit,
  efrSeedOptions,
  efrView,
  longDriveEdit,
  maxDriveEdit,
  withValues,
} from './efr-seed.js';
export { D1, D_MIN, DOCS_SLOTS, documentsDriveEdit, largestOf } from './documents-seed.js';
