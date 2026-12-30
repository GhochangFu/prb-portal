// The entry `@prb/db/connections` (R1-14, planner decision P3): the drive connections for the
// application login, with no migration code. The API imports only this entry.
export { loadDriveConnectionsConfig, type DriveConnectionsConfig } from './config.js';
export {
  DriveConnections,
  createDriveConnections,
  type DriveConnectionsDeps,
  type DriveRegistryRow,
} from './drive-connections.js';
export { DriveNotFoundError, DriveNotReadyError, DriveUnavailableError } from './errors.js';
export { listDrives } from './registry.js';
export type { CentralDatabase, DriveDatabase } from './schema.js';
