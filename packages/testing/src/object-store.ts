// A real S3 store with Object Lock for integration tests (SeaweedFS, the image of
// infra/dev/docker-compose.yml). The host port is fixed, so the endpoint is the same after
// stopServer() and startServer() (as startSecondServer of @prb/db); a caller can give the port.
// The files bucket and its identity are for @prb/files (R1-15). The keys are made at run time.
// The store has SSE-S3 (server-side encryption with the keys of the store).
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import {
  CreateBucketCommand,
  DeleteObjectTaggingCommand,
  PutBucketCorsCommand,
  PutObjectTaggingCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { GenericContainer, Wait } from 'testcontainers';
import { freePort } from './free-port.js';
import { removeContainer } from './remove-container.js';
import { testPassword } from './secrets.js';

const run = promisify(execFile);

const IMAGE =
  'chrislusf/seaweedfs:4.56@sha256:01e431db4f26c46be5c9a038e52931e7a067066b4d1fa3cbf08f720481f8466d';
const CONTAINER_PORT = 8333;
const REGION = 'us-east-1';
const IDENTITY_FILE = '/etc/seaweedfs/s3.json';

export interface StartedObjectStore {
  endpoint: string; // http://host:port
  region: string; // 'us-east-1'
  rootKeys: { accessKeyId: string; secretAccessKey: string };
  workerKeys: { accessKeyId: string; secretAccessKey: string }; // read, write, list; not admin
  filesBucket: string; // 'prb-files-test': no Object Lock
  filesKeys: { accessKeyId: string; secretAccessKey: string }; // read and write of filesBucket only
  /** Sets the CORS of the files bucket: PUT and GET from this origin (the portal). */
  allowOrigin(origin: string): Promise<void>;
  /**
   * The tags of an object of the files bucket (R1-173), with the root login: in AWS, the virus scan
   * writes its result there. The tags replace all tags of the object; no tag removes them.
   */
  tagObject(key: string, tags: Record<string, string>): Promise<void>;
  stopServer(): Promise<void>; // docker stop: the data stays
  startServer(): Promise<void>; // docker start, then wait until the store answers
  stop(): Promise<void>; // remove the container
}

// Made at run time for each test process; the store and the tests read them from here.
const ROOT_KEYS = { accessKeyId: 's3-test-root', secretAccessKey: testPassword('s3-root') };
const WORKER_KEYS = { accessKeyId: 's3-test-worker', secretAccessKey: testPassword('s3-worker') };
const FILES_KEYS = { accessKeyId: 's3-test-files', secretAccessKey: testPassword('s3-files') };
const FILES_BUCKET = 'prb-files-test';

// SeaweedFS names the fields accessKey and secretKey in its identity file.
function credential(keys: { accessKeyId: string; secretAccessKey: string }) {
  return { accessKey: keys.accessKeyId, secretKey: keys.secretAccessKey };
}

const IDENTITIES = JSON.stringify({
  identities: [
    {
      name: 'root',
      credentials: [credential(ROOT_KEYS)],
      actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'],
    },
    {
      name: 'worker',
      credentials: [credential(WORKER_KEYS)],
      actions: [
        'Read',
        'Write',
        'List',
        'PutObjectRetention',
        'GetObjectRetention',
        'GetBucketObjectLockConfiguration',
      ],
    },
    {
      // The actions are for 1 bucket only (the form Action:bucket of SeaweedFS).
      name: 'files',
      credentials: [credential(FILES_KEYS)],
      actions: [`Read:${FILES_BUCKET}`, `Write:${FILES_BUCKET}`],
    },
  ],
});

// Any HTTP answer (even 403 without keys) shows that the S3 server listens.
async function waitUntilReady(endpoint: string): Promise<void> {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      await fetch(endpoint, { signal: AbortSignal.timeout(2000) });
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
}

export async function startObjectStore(
  options: { hostPort?: number } = {},
): Promise<StartedObjectStore> {
  const port = options.hostPort ?? (await freePort());
  const container = await new GenericContainer(IMAGE)
    .withCommand([
      'server',
      '-dir=/data',
      '-ip.bind=0.0.0.0',
      // Each bucket gets about 7 volumes; the default limit of 10 volumes allows only 4 buckets.
      '-volume.max=1000',
      '-s3',
      `-s3.port=${String(CONTAINER_PORT)}`,
      `-s3.config=${IDENTITY_FILE}`,
    ])
    .withCopyContentToContainer([{ content: IDENTITIES, target: IDENTITY_FILE }])
    // SSE-S3 needs a key-encryption key (s3.sse.kek: 256 bits as hex); without it, each put with
    // ServerSideEncryption fails. One key per container, made at run time; docker start keeps it.
    .withEnvironment({ WEED_S3_SSE_KEK: randomBytes(32).toString('hex') })
    .withExposedPorts({ container: CONTAINER_PORT, host: port })
    .withWaitStrategy(Wait.forListeningPorts())
    .start();
  const endpoint = `http://${container.getHost()}:${String(port)}`;
  const id = container.getId();
  const root = new S3Client({
    endpoint,
    region: REGION,
    credentials: ROOT_KEYS,
    forcePathStyle: true,
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  try {
    await waitUntilReady(endpoint);
    await root.send(new CreateBucketCommand({ Bucket: FILES_BUCKET }));
  } catch (error) {
    // A failed set-up must not leave a container.
    root.destroy();
    await removeContainer(container).catch(() => undefined);
    throw error;
  }
  return {
    endpoint,
    region: REGION,
    rootKeys: ROOT_KEYS,
    workerKeys: WORKER_KEYS,
    filesBucket: FILES_BUCKET,
    filesKeys: FILES_KEYS,
    async allowOrigin(origin) {
      await root.send(
        new PutBucketCorsCommand({
          Bucket: FILES_BUCKET,
          CORSConfiguration: {
            CORSRules: [
              {
                AllowedOrigins: [origin],
                AllowedMethods: ['PUT', 'GET'],
                AllowedHeaders: ['content-type', 'x-amz-checksum-sha256'],
                MaxAgeSeconds: 600,
              },
            ],
          },
        }),
      );
    },
    async tagObject(key, tags) {
      const TagSet = Object.entries(tags).map(([Key, Value]) => ({ Key, Value }));
      const object = { Bucket: FILES_BUCKET, Key: key };
      await (TagSet.length === 0
        ? root.send(new DeleteObjectTaggingCommand(object))
        : root.send(new PutObjectTaggingCommand({ ...object, Tagging: { TagSet } })));
    },
    async stopServer() {
      await run('docker', ['stop', '-t', '0', id]);
    },
    async startServer() {
      await run('docker', ['start', id]);
      await waitUntilReady(endpoint);
    },
    async stop() {
      root.destroy();
      await removeContainer(container);
    },
  };
}
