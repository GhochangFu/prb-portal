// The public list of the published drives (R1-97): for a visitor with no session. The answer has
// only the public facts of @prb/eligibility; no session is read and nothing is written.
//
// The facts come from a cache in the process (PUBLIC_DRIVES_CACHE_SECONDS). Its age uses the
// service clock. Parallel requests share 1 load. A failed load is not kept: the old facts serve
// for STALE_MS, then the answer is 500, never an empty list. The cache has no window: the window,
// the edit state and `now` come from the clock at each request, so a drive is never open after its
// last second.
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
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';

const MS = 1000;
/** The old facts serve for this time after a failed load. */
const STALE_MS = 600 * MS;

interface CachedFacts {
  facts: PublicDriveFacts[];
  /** The service clock at the start of the load. */
  loadedAtMs: number;
}

@Injectable()
export class PublicDrivesService {
  private cached: CachedFacts | null = null;
  private loading: Promise<PublicDriveFacts[]> | null = null;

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
      taken = await this.runtime.publicDrivesLimit.take(ip);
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
    try {
      return await this.loading;
    } catch {
      // load() wrote the line. The old facts serve up to and with the last millisecond.
      const old = this.youngerThan(STALE_MS + 1);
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
      const facts: PublicDriveFacts[] = [];
      for (const drive of await listPublicDrives(this.runtime.db)) {
        const { driveCode, version } = drive;
        const read = await readConfigVersion(this.runtime.db, driveCode, version);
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
}
