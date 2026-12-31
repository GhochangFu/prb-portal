// The files of the documents in the memory of the page (R1-153 part 2, planner decision P10). Each
// file loads 1 time, also when 2 parts of the page ask for it; the larger view uses the same file.
// A failed load is not kept, so "Try again" loads it again. The files go with the page: nothing is
// in a storage of the browser (shared computers, design §7).

export type LoadedFile =
  | { status: 'ready'; kind: 'jpeg' | 'pdf'; blob: Blob }
  /** The file is there, and the browser does not show it (not a JPEG or a PDF, or too large). */
  | { status: 'unreadable' }
  /** The link or the load failed: a new try can help. */
  | { status: 'failed' };

/** The key of a version of a file: a new upload has another time of its check. */
export function fileKeyOf(driveCode: string, slot: string, checkedAt: string | null): string {
  return `${driveCode} ${slot} ${checkedAt ?? ''}`;
}

export interface FileMemory {
  get: (key: string, load: () => Promise<LoadedFile>) => Promise<LoadedFile>;
  /** The file of a new upload: it replaces the older versions of its slot. */
  put: (key: string, file: Promise<LoadedFile>) => void;
}

export function createFileMemory(maxLoads = 2): FileMemory {
  const files = new Map<string, Promise<LoadedFile>>();
  const waiting: (() => void)[] = [];
  let running = 0;

  const run = async (load: () => Promise<LoadedFile>): Promise<LoadedFile> => {
    if (running >= maxLoads) await new Promise<void>((resolve) => waiting.push(resolve));
    running += 1;
    try {
      return await load();
    } catch {
      return { status: 'failed' };
    } finally {
      running -= 1;
      waiting.shift()?.();
    }
  };

  return {
    get(key, load) {
      const known = files.get(key);
      if (known !== undefined) return known;
      const file = run(load);
      files.set(key, file);
      void file.then((result) => {
        if (result.status === 'failed' && files.get(key) === file) files.delete(key);
      });
      return file;
    },
    put(key, file) {
      const slot = key.slice(0, key.lastIndexOf(' ') + 1);
      for (const old of [...files.keys()]) {
        if (slot !== '' && old.startsWith(slot)) files.delete(old);
      }
      files.set(key, file);
    },
  };
}
