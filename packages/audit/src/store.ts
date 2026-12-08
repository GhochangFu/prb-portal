// The write-once store of the daily copy (design 14.4): an S3 bucket with Object Lock. Each object
// is put with mode COMPLIANCE and a retain-until time, so no key can change or remove it before
// that time, and with SSE-S3 (encrypted at rest with the keys of the store). This store only
// reads, lists and puts: it has no operation that removes an object or a version. No error and no
// value of this module holds a key.
import {
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  ListObjectVersionsCommand,
  PutObjectCommand,
  S3Client,
  type ObjectVersion,
} from '@aws-sdk/client-s3';
import { AuditJobError } from './errors.js';

export interface AuditS3Config {
  bucket: string;
  endpoint: string | undefined; // undefined: AWS S3
  region: string;
  // Both undefined: the default credentials of the SDK (for example a role of the host).
  accessKeyId: string | undefined;
  secretAccessKey: string | undefined;
}

// The largest copy object that the chain check reads: a larger data object is a copy_mismatch.
// The daily copy does not check it (a day of more than 512 MiB is not expected).
export const MAX_COPY_OBJECT_BYTES = 512 * 1024 * 1024;

// The oldest version of a key: its id, its size in bytes and the time the store wrote it.
export interface AuditStoredVersion {
  versionId: string;
  size: number;
  lastModified: Date | undefined; // set by the store, not by the writer of the object
}

// A key of the store. oldest is undefined when the key has only delete markers.
export interface AuditStoreKey {
  key: string;
  oldest: AuditStoredVersion | undefined;
}

export interface AuditStore {
  // Throws AuditJobError('bucket_not_write_once') when the bucket has no Object Lock.
  assertWriteOnce(): Promise<void>;
  // Puts a new version with mode COMPLIANCE until retainUntil.
  put(key: string, body: Uint8Array, retainUntil: Date): Promise<void>;
  // The bytes of the oldest version of the key, or undefined when the key has no version.
  getOldest(key: string): Promise<Uint8Array | undefined>;
  // The bytes of the version of the key.
  getVersion(key: string, versionId: string): Promise<Uint8Array>;
  // The keys with the prefix that have a version or a delete marker, in byte order. A delete
  // marker does not hide a key.
  list(prefix: string): Promise<string[]>;
  // The same keys, each with its oldest version, from 1 listing of the versions.
  listOldest(prefix: string): Promise<AuditStoreKey[]>;
}

// The errors of the store calls of the jobs. A storage error can have a network code (for example
// ECONNREFUSED), but it is not a database that does not answer: a job that gets one fails.
const storageErrors = new WeakSet<object>();

// Runs a call of the store and marks its error as a storage error.
export async function storage<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (typeof error === 'object' && error !== null) storageErrors.add(error);
    throw error;
  }
}

export function isStorageError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && storageErrors.has(error);
}

function lastModified(version: ObjectVersion): number {
  return version.LastModified?.getTime() ?? Number.POSITIVE_INFINITY;
}

// The timeouts of each store call, in ms. A call that has no connection after connectionTimeoutMs,
// or no full answer after requestTimeoutMs, fails with a TimeoutError (the SDK then tries again).
// Without them, a store that accepts the connection and never answers keeps the job, and its
// transaction and advisory lock, open for ever.
export interface AuditStoreTimeouts {
  connectionTimeoutMs?: number; // default 5 000
  requestTimeoutMs?: number; // default 120 000
}

export function createS3AuditStore(
  config: AuditS3Config,
  timeouts: AuditStoreTimeouts = {},
): AuditStore {
  const { accessKeyId, secretAccessKey } = config;
  const client = new S3Client({
    region: config.region,
    requestHandler: {
      connectionTimeout: timeouts.connectionTimeoutMs ?? 5_000,
      requestTimeout: timeouts.requestTimeoutMs ?? 120_000,
      // Without this, a request timeout only logs a warning.
      throwOnRequestTimeout: true,
    },
    ...(config.endpoint === undefined ? {} : { endpoint: config.endpoint, forcePathStyle: true }),
    ...(accessKeyId === undefined || secretAccessKey === undefined
      ? {}
      : { credentials: { accessKeyId, secretAccessKey } }),
  });
  const Bucket = config.bucket;

  async function getVersion(key: string, versionId: string): Promise<Uint8Array> {
    const result = await client.send(
      new GetObjectCommand({ Bucket, Key: key, VersionId: versionId }),
    );
    return (await result.Body?.transformToByteArray()) ?? new Uint8Array();
  }

  // The keys of the versions and of the delete markers with the prefix. For each key, the lowest
  // LastModified wins; on a tie, the version listed last (S3 lists the newest first).
  async function listOldest(prefix: string): Promise<AuditStoreKey[]> {
    const oldest = new Map<string, ObjectVersion | undefined>();
    let keyMarker: string | undefined;
    let versionIdMarker: string | undefined;
    for (;;) {
      const page = await client.send(
        new ListObjectVersionsCommand({
          Bucket,
          Prefix: prefix,
          KeyMarker: keyMarker,
          VersionIdMarker: versionIdMarker,
        }),
      );
      for (const version of page.Versions ?? []) {
        if (version.Key === undefined) continue;
        const found = oldest.get(version.Key);
        if (found === undefined || lastModified(version) <= lastModified(found)) {
          oldest.set(version.Key, version);
        }
      }
      for (const marker of page.DeleteMarkers ?? []) {
        if (marker.Key !== undefined && !oldest.has(marker.Key)) oldest.set(marker.Key, undefined);
      }
      keyMarker = page.NextKeyMarker;
      versionIdMarker = page.NextVersionIdMarker;
      if (page.IsTruncated !== true || keyMarker === undefined) break;
    }
    return [...oldest.entries()]
      .sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
      .map(([key, version]) => ({
        key,
        // A version without a size is taken as too large: it is not read.
        oldest:
          version?.VersionId === undefined
            ? undefined
            : {
                versionId: version.VersionId,
                size: version.Size ?? Number.POSITIVE_INFINITY,
                lastModified: version.LastModified,
              },
      }));
  }

  return {
    async assertWriteOnce() {
      let enabled: string | undefined;
      try {
        const result = await client.send(new GetObjectLockConfigurationCommand({ Bucket }));
        enabled = result.ObjectLockConfiguration?.ObjectLockEnabled;
      } catch (error) {
        if (!(error instanceof Error && error.name === 'ObjectLockConfigurationNotFoundError')) {
          throw error;
        }
      }
      if (enabled !== 'Enabled') throw new AuditJobError('bucket_not_write_once');
    },

    async put(key, body, retainUntil) {
      // A put with a retention needs a checksum of the body (Content-MD5 or a checksum header).
      // SSE-S3: the store encrypts the object with its own keys; no key is in our settings.
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: key,
          Body: body,
          ObjectLockMode: 'COMPLIANCE',
          ObjectLockRetainUntilDate: retainUntil,
          ChecksumAlgorithm: 'SHA256',
          ServerSideEncryption: 'AES256',
        }),
      );
    },

    async getOldest(key) {
      // The prefix also matches longer keys: only the versions of this key count.
      const found = (await listOldest(key)).find((entry) => entry.key === key);
      if (found?.oldest === undefined) return undefined;
      return getVersion(key, found.oldest.versionId);
    },

    getVersion,

    async list(prefix) {
      return (await listOldest(prefix)).map((entry) => entry.key);
    },

    listOldest,
  };
}
