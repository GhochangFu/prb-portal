// The S3 store of the uploaded files: signed PUT and GET links, a bounded read and the put of the
// print copy. The interface removes only a draft document (R1-153): never a file of a candidate or
// an application PDF (R1-15, L11). A link needs no call to the store. No
// message of an error shows a key, a link or an address (L10).
import {
  DeleteObjectCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { FilesConfig } from './config.js';
import { scanResultOf, type ScanResult } from './scan.js';

export interface FileStore {
  /** A PUT link for 1 key. It signs content-type, content-length and x-amz-checksum-sha256. No call to the store. */
  presignPut(input: {
    key: string;
    contentType: string;
    sizeBytes: number;
    sha256: string;
  }): Promise<{
    url: string;
    headers: { 'Content-Type': string; 'Content-Length': string; 'x-amz-checksum-sha256': string };
    expiresAt: Date;
  }>;
  /**
   * A GET link for 1 key. attachment: P15. fileName: the name of the download
   * (^[A-Za-z0-9._-]{1,64}$, not only dots), only with attachment (R1-17 P10); another name gives
   * FileStorageError. contentType: the type of the answer (the signed response-content-type,
   * R1-25). versionId: only this version of the object (R1-173). No call to the store.
   */
  presignGet(
    key: string,
    options?: {
      attachment?: boolean;
      fileName?: string;
      contentType?: string;
      versionId?: string;
    },
  ): Promise<{ url: string; expiresAt: Date }>;
  /**
   * The result of the virus scan of the newest version of the object (R1-173, GetObjectTagging).
   * versionId: that version, only in a bucket with versioning. Each failure, also a missing object
   * and an aborted signal, gives FileStorageError.
   */
  scanOf(
    key: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ result: ScanResult; versionId?: string }>;
  /** The size of the object, or undefined when the key has no object (HeadObject). */
  sizeOf(key: string): Promise<number | undefined>;
  /** At most maxBytes + 1 bytes of the object (the stream stops there), or undefined when it is missing. */
  read(key: string, maxBytes: number): Promise<Uint8Array | undefined>;
  /** Puts the print copy (Content-Type image/jpeg, ChecksumAlgorithm SHA256). */
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /**
   * R1-153: removes 1 object below `draft-documents/`. Each other key gives FileStorageError. An
   * object that is not there is no error.
   */
  removeDraftDocument(key: string): Promise<void>;
  close(): void;
}

/** The error of a store call. Its message is the fixed text 'file_storage_error'; `cause` keeps the SDK error. */
export class FileStorageError extends Error {
  /** The name of the SDK error (it holds no key), for errorFields. */
  readonly code?: string;

  constructor(cause: unknown) {
    super('file_storage_error', { cause });
    this.name = 'FileStorageError';
    const name: unknown = cause instanceof Error ? cause.name : undefined;
    if (typeof name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(name)) this.code = name;
  }
}

// The name of a download (R1-17 planner decision P10): no quote, no slash, no space.
const FILE_NAME_PATTERN = /^(?!\.+$)[A-Za-z0-9._-]{1,64}$/;

// The Content-Disposition of a GET link, or undefined for inline. A bad name throws (the caller
// gets FileStorageError).
function dispositionOf(options: { attachment?: boolean; fileName?: string }): string | undefined {
  if (options.fileName !== undefined) {
    if (options.attachment !== true || !FILE_NAME_PATTERN.test(options.fileName)) {
      throw new Error('bad file name');
    }
    return `attachment; filename="${options.fileName}"`;
  }
  return options.attachment === true ? 'attachment' : undefined;
}

// R1-153: the 2 objects of a draft PDF (draftSourceKeyOf and draftPdfKeyOf of @prb/documents).
const DRAFT_DOCUMENT_KEY = /^draft-documents\/[a-z][a-z0-9_]{0,52}\/[a-z2-7]{26}\.(?:json|pdf)$/;

interface Failure {
  name?: unknown;
  $metadata?: { httpStatusCode?: number };
}

// The store says that the key has no object.
function isMissing(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, $metadata } = error as Failure;
  return name === 'NoSuchKey' || name === 'NotFound' || $metadata?.httpStatusCode === 404;
}

// The store has a bucket but no such key. A missing bucket is an error.
function isNoSuchKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as Failure).name === 'NoSuchKey';
}

// The only answer with no body: a range of an empty object.
function isEmptyRange(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, $metadata } = error as Failure;
  return name === 'InvalidRange' || $metadata?.httpStatusCode === 416;
}

export function createFileStore(
  config: FilesConfig,
  options: {
    now?: () => Date;
    connectionTimeoutMs?: number;
    requestTimeoutMs?: number;
    maxAttempts?: number;
  } = {},
): FileStore {
  const now = options.now ?? (() => new Date());
  const { s3 } = config;
  const base = (endpoint: string | undefined): S3ClientConfig => ({
    region: s3.region,
    ...(endpoint === undefined ? {} : { endpoint }),
    // A client with an own address puts the bucket in the path. The link client always has one
    // (the public address), so its links stay on the origin that the portal CSP allows.
    forcePathStyle: endpoint !== undefined,
    ...(s3.accessKeyId !== undefined && s3.secretAccessKey !== undefined
      ? { credentials: { accessKeyId: s3.accessKeyId, secretAccessKey: s3.secretAccessKey } }
      : {}),
    // No CRC32 that the SDK adds by itself: the link has the checksum of the candidate only.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  // The client of the calls. The links come from a second client: the host is a part of the
  // signature, and the browser uses the public address.
  const client = new S3Client({
    ...base(s3.endpoint),
    maxAttempts: options.maxAttempts ?? 2,
    requestHandler: {
      connectionTimeout: options.connectionTimeoutMs ?? 2000,
      requestTimeout: options.requestTimeoutMs ?? 5000,
    },
  });
  const linkClient = new S3Client(base(s3.publicEndpoint));

  // The signing date has whole seconds, so expiresAt is the same as X-Amz-Date + the time.
  const signing = (ttlSeconds: number) => {
    const signingDate = new Date(Math.floor(now().getTime() / 1000) * 1000);
    return { signingDate, expiresAt: new Date(signingDate.getTime() + ttlSeconds * 1000) };
  };

  // A failure of the signing is a store error too.
  const signed = async <T>(sign: () => Promise<T>): Promise<T> => {
    try {
      return await sign();
    } catch (error) {
      throw new FileStorageError(error);
    }
  };

  return {
    async presignPut({ key, contentType, sizeBytes, sha256 }) {
      return signed(async () => {
        const { signingDate, expiresAt } = signing(config.uploadLinkTtlSeconds);
        const url = await getSignedUrl(
          linkClient,
          new PutObjectCommand({
            Bucket: s3.bucket,
            Key: key,
            ContentType: contentType,
            ContentLength: sizeBytes,
            ChecksumSHA256: sha256,
          }),
          {
            expiresIn: config.uploadLinkTtlSeconds,
            signingDate,
            signableHeaders: new Set(['content-type', 'content-length']),
            unhoistableHeaders: new Set(['x-amz-checksum-sha256']),
          },
        );
        return {
          url,
          headers: {
            'Content-Type': contentType,
            'Content-Length': String(sizeBytes),
            'x-amz-checksum-sha256': sha256,
          },
          expiresAt,
        };
      });
    },

    async presignGet(key, getOptions = {}) {
      return signed(async () => {
        const disposition = dispositionOf(getOptions);
        const { signingDate, expiresAt } = signing(config.readLinkTtlSeconds);
        const url = await getSignedUrl(
          linkClient,
          new GetObjectCommand({
            Bucket: s3.bucket,
            Key: key,
            ...(disposition === undefined ? {} : { ResponseContentDisposition: disposition }),
            ...(getOptions.contentType === undefined
              ? {}
              : { ResponseContentType: getOptions.contentType }),
            ...(getOptions.versionId === undefined ? {} : { VersionId: getOptions.versionId }),
          }),
          { expiresIn: config.readLinkTtlSeconds, signingDate },
        );
        return { url, expiresAt };
      });
    },

    async scanOf(key, { signal } = {}) {
      try {
        const got = await client.send(
          new GetObjectTaggingCommand({ Bucket: s3.bucket, Key: key }),
          signal === undefined ? {} : { abortSignal: signal },
        );
        const result = scanResultOf(got.TagSet);
        return got.VersionId === undefined ? { result } : { result, versionId: got.VersionId };
      } catch (error) {
        throw new FileStorageError(error);
      }
    },

    async sizeOf(key) {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: s3.bucket, Key: key }));
        return head.ContentLength;
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw new FileStorageError(error);
      }
    },

    async read(key, maxBytes) {
      try {
        const got = await client.send(
          new GetObjectCommand({
            Bucket: s3.bucket,
            Key: key,
            Range: `bytes=0-${String(maxBytes)}`,
          }),
        );
        if (got.Body === undefined) return new Uint8Array();
        // The range limits the answer; the loop is a second limit.
        const chunks: Uint8Array[] = [];
        let length = 0;
        for await (const chunk of got.Body as AsyncIterable<Uint8Array>) {
          chunks.push(chunk);
          length += chunk.length;
          if (length > maxBytes) break;
        }
        const out = new Uint8Array(Math.min(length, maxBytes + 1));
        let at = 0;
        for (const chunk of chunks) {
          const part = chunk.subarray(0, Math.max(0, out.length - at));
          out.set(part, at);
          at += part.length;
        }
        return out;
      } catch (error) {
        if (isNoSuchKey(error)) return undefined;
        if (isEmptyRange(error)) return new Uint8Array();
        throw new FileStorageError(error);
      }
    },

    async put(key, body, contentType) {
      try {
        await client.send(
          new PutObjectCommand({
            Bucket: s3.bucket,
            Key: key,
            Body: body,
            ContentType: contentType,
            ChecksumAlgorithm: 'SHA256',
          }),
        );
      } catch (error) {
        throw new FileStorageError(error);
      }
    },

    async removeDraftDocument(key) {
      if (!DRAFT_DOCUMENT_KEY.test(key)) throw new FileStorageError(new Error('bad draft key'));
      try {
        await client.send(new DeleteObjectCommand({ Bucket: s3.bucket, Key: key }));
      } catch (error) {
        throw new FileStorageError(error);
      }
    },

    close() {
      client.destroy();
      linkClient.destroy();
    },
  };
}
