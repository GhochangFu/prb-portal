// The file store of the API (R1-15 planner decision P8), as DriveConnectionsHolder: the holder
// reads the settings FILES_S3_* (loadFilesConfig of process.env) and makes the store at the first
// get, not at the start, so the other routes work without these settings. A bad setting throws
// ConfigError at each get (the caller gives 503 storage_unavailable). The holder closes the store
// at the module end.
import type { OnModuleDestroy } from '@nestjs/common';
import { createFileStore, loadFilesConfig, type FileStore, type FilesConfig } from '@prb/files';

export interface HeldFileStore {
  store: FileStore;
  config: FilesConfig;
}

/** The store of the settings of the process environment. */
function storeOfEnv(): HeldFileStore {
  const config = loadFilesConfig(process.env);
  return { store: createFileStore(config), config };
}

export class FileStoreHolder implements OnModuleDestroy {
  readonly #make: () => HeldFileStore;
  #held: HeldFileStore | undefined;

  constructor(make: () => HeldFileStore = storeOfEnv) {
    this.#make = make;
  }

  /** The store and its settings. Throws ConfigError for bad settings. */
  get(): HeldFileStore {
    this.#held ??= this.#make();
    return this.#held;
  }

  /** Tests only: a store with its own signing clock. The holder closes the old store. */
  use(value: HeldFileStore): void {
    this.#held?.store.close();
    this.#held = value;
  }

  onModuleDestroy(): void {
    const held = this.#held;
    this.#held = undefined;
    held?.store.close();
  }
}
