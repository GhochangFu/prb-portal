// A test support file (not a test): the memory store M of the R1-43 test cases. An AuditStore in
// memory: put keeps each version, and no call removes a version. listOldest gives the keys with
// the prefix in byte order, each with its oldest version (the lowest LastModified; on a tie, the
// first put). M records each call of listOldest (with its prefix), getVersion (with its key) and
// put (with its key). assertWriteOnce passes.
import type { AuditStore, AuditStoreKey } from '../../src/index.js';

export interface StoreCall {
  op: 'listOldest' | 'getVersion' | 'put';
  name: string; // the prefix of listOldest, else the key
}

interface Version {
  versionId: string;
  bytes: Buffer;
  lastModified: Date;
}

export interface MemoryStore extends AuditStore {
  // Puts a version with the given LastModified (a test helper, not an AuditStore call).
  putAt(key: string, bytes: Uint8Array, lastModified: Date): void;
  calls: StoreCall[];
  resetCalls(): void;
  // A new store with the same versions (no calls). `keep` leaves out each key that it refuses.
  copy(keep?: (key: string) => boolean): MemoryStore;
  // Each key of the store, in byte order.
  keys(): string[];
}

function byteOrder(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

export function memoryStore(clock: () => Date = () => new Date()): MemoryStore {
  return storeOf(new Map(), clock);
}

function storeOf(versions: Map<string, Version[]>, clock: () => Date): MemoryStore {
  let next = 0;
  for (const list of versions.values()) next += list.length;
  const calls: StoreCall[] = [];

  const add = (key: string, bytes: Uint8Array, lastModified: Date): void => {
    next += 1;
    const list = versions.get(key) ?? [];
    list.push({
      versionId: `v${String(next).padStart(8, '0')}`,
      bytes: Buffer.from(bytes),
      lastModified,
    });
    versions.set(key, list);
  };

  const oldestOf = (key: string): Version | undefined => {
    let found: Version | undefined;
    for (const version of versions.get(key) ?? []) {
      if (found === undefined || version.lastModified.getTime() < found.lastModified.getTime()) {
        found = version;
      }
    }
    return found;
  };

  const listOldest = (prefix: string): AuditStoreKey[] =>
    [...versions.keys()]
      .filter((key) => key.startsWith(prefix))
      .sort(byteOrder)
      .map((key) => {
        const oldest = oldestOf(key);
        return {
          key,
          oldest:
            oldest === undefined
              ? undefined
              : {
                  versionId: oldest.versionId,
                  size: oldest.bytes.length,
                  lastModified: oldest.lastModified,
                },
        };
      });

  return {
    calls,
    resetCalls() {
      calls.length = 0;
    },
    putAt: add,
    copy(keep = () => true) {
      const copied = new Map<string, Version[]>();
      for (const [key, list] of versions) {
        if (keep(key))
          copied.set(
            key,
            list.map((version) => ({ ...version })),
          );
      }
      return storeOf(copied, clock);
    },
    keys() {
      return [...versions.keys()].sort(byteOrder);
    },
    assertWriteOnce() {
      return Promise.resolve();
    },
    put(key, body) {
      calls.push({ op: 'put', name: key });
      add(key, body, clock());
      return Promise.resolve();
    },
    getOldest(key) {
      const oldest = oldestOf(key);
      return Promise.resolve(oldest === undefined ? undefined : Buffer.from(oldest.bytes));
    },
    getVersion(key, versionId) {
      calls.push({ op: 'getVersion', name: key });
      const found = versions.get(key)?.find((version) => version.versionId === versionId);
      if (found === undefined) return Promise.reject(new Error('NoSuchVersion'));
      return Promise.resolve(Buffer.from(found.bytes));
    },
    list(prefix) {
      return Promise.resolve(listOldest(prefix).map((entry) => entry.key));
    },
    listOldest(prefix) {
      calls.push({ op: 'listOldest', name: prefix });
      return Promise.resolve(listOldest(prefix));
    },
  };
}
