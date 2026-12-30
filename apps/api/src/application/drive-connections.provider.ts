// The drive connections of the API (R1-02 note 2, R1-14 lead decision L2): 1 pool for each drive
// database, with the login of the setting CENTRAL_DATABASE_URL (prb_app, in the admin group
// prb_admin, R1-117) and DRIVE_POOL_MAX. The
// holder makes the connections at the first get, not at the start (planner decision P2), and
// destroys them at the module end. This is the only file of the API that imports the connections
// entry of the database package (planner decision P3): that entry has no migration code.
import type { OnModuleDestroy } from '@nestjs/common';
import {
  createDriveConnections,
  listDrives,
  loadDriveConnectionsConfig,
  DriveNotFoundError,
  DriveNotReadyError,
  DriveUnavailableError,
  type CentralDatabase,
  type DriveConnections,
  type DriveDatabase,
} from '@prb/db/connections';
import type { Kysely, Transaction } from 'kysely';

export type DriveDb = Kysely<DriveDatabase>;
export type DriveTrx = Transaction<DriveDatabase>;
export { DriveNotFoundError, DriveNotReadyError, DriveUnavailableError };

/**
 * R1-152: the codes of the drives with the state ready, in the order of the code. A ready drive
 * without a published version is in the list too.
 */
export async function readyDriveCodes(central: Kysely<unknown>): Promise<string[]> {
  const drives = await listDrives(central as Kysely<CentralDatabase>);
  return drives.filter((drive) => drive.state === 'ready').map((drive) => drive.driveCode);
}

/** The connections of the settings of the process environment. */
function connectionsOfEnv(): DriveConnections {
  return createDriveConnections(loadDriveConnectionsConfig(process.env));
}

export class DriveConnectionsHolder implements OnModuleDestroy {
  readonly #make: () => DriveConnections;
  #connections: DriveConnections | undefined;

  constructor(make: () => DriveConnections = connectionsOfEnv) {
    this.#make = make;
  }

  /**
   * The Kysely of the drive database. Throws DriveNotFoundError, DriveNotReadyError, the error
   * of a bad setting, or an error of the central database.
   */
  get(driveCode: string): Promise<DriveDb> {
    this.#connections ??= this.#make();
    return this.#connections.get(driveCode);
  }

  async onModuleDestroy(): Promise<void> {
    const connections = this.#connections;
    this.#connections = undefined;
    await connections?.destroyAll();
  }
}
