// The public list of the published drives (R1-97): for a visitor with no session. The answer has
// only the public facts of @prb/eligibility; no session is read and nothing is written.
//
// The facts come from a cache in the process (PUBLIC_DRIVES_CACHE_SECONDS). Its age uses the
// service clock. Parallel requests share 1 load. A failed load is not kept: the old facts serve
// for STALE_MS, then the answer is 500, never an empty list. The cache has no window: the window,
// the edit state and `now` come from the clock at each request, so a drive is never open after its
// last second.
//
// The portal waits 2 s for the answer. Thus the limit has LIMIT_WAIT_MS, and a load has STALE_WAIT_MS
// when old facts can serve. A load that does not end in LOAD_MS fails, and the next request starts a
// new load: 1 dead connection does not stop the list. These waits use the real time.
//
// The pool of the database is also the pool of the log-in. Thus the database stops a statement
// after STATEMENT_MS, and no more than MAX_READS reads run, with those that nobody waits for.
//
// The log lines: public_drives_limit_failed (Redis does not answer; the request goes on, lead
// decision L2), public_drive_unreadable (a version that is not readable; the drive is left out) and
// public_drives_load_failed. The last 2 come 1 time for each load. No line has an address, a file
// content or a connection text.
import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { errorFields } from '@prb/audit';
import { listPublicDrives, readConfigVersion } from '@prb/drive-config/read';
import {
  publicDrivesAt,
  publicFactsOf,
  type PublicDriveFacts,
  type PublicDrivesResponse,
} from '@prb/eligibility';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import type { Request } from 'express';
import { sql, type Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';

const MS = 1000;
/** The old facts serve for this time after a failed load. */
const STALE_MS = 600 * MS;

const LIMIT_WAIT_MS = 500;
const STALE_WAIT_MS = 1000;
const LOAD_MS = 5 * MS;
const STATEMENT_MS = 3 * MS;
const MAX_READS = 2;

/** The result, or an error when it takes longer. */
async function within<T>(waitMs: number, result: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error('too_late'));
    }, waitMs);
  });
  try {
    return await Promise.race([result, late]);
  } finally {
    clearTimeout(timer);
  }
}

interface CachedFacts {
  facts: PublicDriveFacts[];
  /** The service clock at the start of the load. */
  loadedAtMs: number;
}

@Injectable()
export class PublicDrivesService {
  private cached: CachedFacts | null = null;
  private loading: Promise<PublicDriveFacts[]> | null = null;
  /** The reads that did not end. Each has 1 connection. */
  private reads = 0;

  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /** Throws CodedHttpException (429), BadRequestException (no address) and 500. */
  async list(req: Request): Promise<PublicDrivesResponse> {
    const requestId = requestIdOf(req);
    await this.takeLimit(clientIpOf(req), requestId);
    const facts = await this.facts(requestId);
    const now = this.runtime.now();
    return { now: now.toISOString(), drives: publicDrivesAt(facts, now) };
  }

  /** The next request loads the facts again. For tests: no route calls it. */
  clearCache(): void {
    this.cached = null;
  }

  private async takeLimit(ip: string, requestId: string | null): Promise<void> {
    let taken;
    try {
      taken = await within(LIMIT_WAIT_MS, this.runtime.publicDrivesLimit.take(ip));
    } catch (error) {
      this.logger.warn(
        { event: 'public_drives_limit_failed', ...errorFields(error), requestId },
        'public drives limit failed',
      );
      return;
    }
    if (!taken.allowed) {
      throw new CodedHttpException(429, 'too_many_requests', {
        retryAfterSeconds: taken.retryAfterSeconds,
      });
    }
  }

  private async facts(requestId: string | null): Promise<PublicDriveFacts[]> {
    const fresh = this.youngerThan(this.runtime.config.publicDrivesCacheSeconds * MS);
    if (fresh !== null) return fresh;
    this.loading ??= this.load(requestId).finally(() => {
      this.loading = null;
    });
    const { loading } = this;
    // The old facts serve up to and with the last millisecond.
    const old = this.youngerThan(STALE_MS + 1);
    try {
      return await (old === null ? loading : within(STALE_WAIT_MS, loading));
    } catch {
      // load() writes the line of a failure.
      if (old !== null) return old;
      throw new InternalServerErrorException();
    }
  }

  /** The cached facts when their age is below the limit. A clock that went back gives null. */
  private youngerThan(limitMs: number): PublicDriveFacts[] | null {
    if (this.cached === null) return null;
    const ageMs = this.runtime.now().getTime() - this.cached.loadedAtMs;
    return ageMs >= 0 && ageMs < limitMs ? this.cached.facts : null;
  }

  private async load(requestId: string | null): Promise<PublicDriveFacts[]> {
    const loadedAtMs = this.runtime.now().getTime();
    try {
      const facts = await within(LOAD_MS, this.read(requestId));
      this.cached = { facts, loadedAtMs };
      return facts;
    } catch (error) {
      this.logger.error(
        { event: 'public_drives_load_failed', ...errorFields(error), requestId },
        'public drives load failed',
      );
      throw error;
    }
  }

  private async read(requestId: string | null): Promise<PublicDriveFacts[]> {
    if (this.reads >= MAX_READS) throw new Error('too_many_reads');
    this.reads += 1;
    try {
      return await this.runtime.db.transaction().execute(async (trx) => {
        await sql`select pg_catalog.set_config('statement_timeout', ${String(STATEMENT_MS)}, true)`.execute(
          trx,
        );
        return this.readFacts(trx, requestId);
      });
    } finally {
      this.reads -= 1;
    }
  }

  /** The facts of each readable version. Throws when drives are published and none is readable. */
  private async readFacts(
    db: Kysely<unknown>,
    requestId: string | null,
  ): Promise<PublicDriveFacts[]> {
    const drives = await listPublicDrives(db);
    const facts: PublicDriveFacts[] = [];
    for (const drive of drives) {
      const { driveCode, version } = drive;
      const read = await readConfigVersion(db, driveCode, version);
      if (!read.ok) {
        this.logger.warn(
          { event: 'public_drive_unreadable', driveCode, version, code: read.code, requestId },
          'public drive unreadable',
        );
        continue;
      }
      const newVersionAt = drive.replacesEarlier ? drive.liveAt.toISOString() : null;
      facts.push(publicFactsOf(read.facts, read.rules, newVersionAt));
    }
    if (facts.length === 0 && drives.length > 0) throw new Error('no_readable_drive');
    return facts;
  }
}
