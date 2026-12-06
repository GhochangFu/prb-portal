// The write-once store of the daily copy (design 14.4): an S3 bucket with Object Lock. Each object
// is put with mode COMPLIANCE and a retain-until time, so no key can change or remove it before
// that time. This store only reads, lists and puts: it has no operation that removes an object or
// a version. No error and no value of this module holds a key.
import {
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  ListObjectVersionsCommand,
  ListObjectsV2Command,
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

export interface AuditStore {
  // Throws AuditJobError('bucket_not_write_once') when the bucket has no Object Lock.
  assertWriteOnce(): Promise<void>;
  // Puts a new version with mode COMPLIANCE until retainUntil.
  put(key: string, body: Uint8Array, retainUntil: Date): Promise<void>;
  // The bytes of the oldest version of the key, or undefined when the key has no version.
  getOldest(key: string): Promise<Uint8Array | undefined>;
  // The keys with the prefix, in byte order.
  list(prefix: string): Promise<string[]>;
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

export function createS3AuditStore(config: AuditS3Config): AuditStore {
  const { accessKeyId, secretAccessKey } = config;
  const client = new S3Client({
    region: config.region,
    ...(config.endpoint === undefined ? {} : { endpoint: config.endpoint, forcePathStyle: true }),
    ...(accessKeyId === undefined || secretAccessKey === undefined
      ? {}
      : { credentials: { accessKeyId, secretAccessKey } }),
  });
  const Bucket = config.bucket;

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
      await client.send(
        new PutObjectCommand({
          Bucket,
          Key: key,
          Body: body,
          ObjectLockMode: 'COMPLIANCE',
          ObjectLockRetainUntilDate: retainUntil,
          ChecksumAlgorithm: 'SHA256',
        }),
      );
    },

    async getOldest(key) {
      // The prefix also matches longer keys: only the versions of this key count. The lowest
      // LastModified wins; on a tie, the version listed last (S3 lists the newest first).
      let oldest: ObjectVersion | undefined;
      let keyMarker: string | undefined;
      let versionIdMarker: string | undefined;
      for (;;) {
        const page = await client.send(
          new ListObjectVersionsCommand({
            Bucket,
            Prefix: key,
            KeyMarker: keyMarker,
            VersionIdMarker: versionIdMarker,
          }),
        );
        for (const version of page.Versions ?? []) {
          if (version.Key !== key) continue;
          if (oldest === undefined || lastModified(version) <= lastModified(oldest)) {
            oldest = version;
          }
        }
        keyMarker = page.NextKeyMarker;
        versionIdMarker = page.NextVersionIdMarker;
        if (page.IsTruncated !== true || keyMarker === undefined) break;
      }
      if (oldest === undefined) return undefined;
      const result = await client.send(
        new GetObjectCommand({ Bucket, Key: key, VersionId: oldest.VersionId }),
      );
      return (await result.Body?.transformToByteArray()) ?? new Uint8Array();
    },

    async list(prefix) {
      const keys: string[] = [];
      let token: string | undefined;
      for (;;) {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket, Prefix: prefix, ContinuationToken: token }),
        );
        for (const object of page.Contents ?? []) {
          if (object.Key !== undefined) keys.push(object.Key);
        }
        token = page.NextContinuationToken;
        if (page.IsTruncated !== true || token === undefined) break;
      }
      return keys.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    },
  };
}
