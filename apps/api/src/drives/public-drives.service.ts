// The public list of the published drives (R1-97) and their advertisements (R1-103): for a visitor
// with no session. The answers have only the public facts of @prb/eligibility; no session is read and
// nothing is written. The 2 routes share 1 cache, 1 load and the limit of 1 address.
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
// public_drives_load_failed. R1-103: public_area_names_failed (the names of the places cannot be read)
// and public_rule_text_missing (a rule with no text; the page says that it does not show each rule).
// All but the first come 1 time for each load. No line has an address, a file content or a connection
// text.
//
// R1-131: the public official PDF of each drive is in the same load. The key of the file stays in the
// process: an answer has only a signed link of 60 s. After a removal, the cache can still give a link
// until its next load.
import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { errorFields } from '@prb/audit';
import { ConfigError } from '@prb/config';
import {
  listPublicDrives,
  listPublicPdfs,
  readConfigVersion,
  withStatementLimit,
} from '@prb/drive-config/read';
import type { PublicPdf } from '@prb/drive-config/read';
import {
  publicAdvertisementOf,
  publicDrivesAt,
  type AreaNames,
  type PublicAdvertisementFacts,
  type PublicAdvertisementsResponse,
  type PublicDrivesResponse,
} from '@prb/eligibility';
import { FileStorageError } from '@prb/files';
import { CodedHttpException, LOGGER, clientIpOf, requestIdOf } from '@prb/http';
import type { DriveFacts } from '@prb/drives';
import type { RuleConfig } from '@prb/rules';
import type { Request } from 'express';
import type { Logger } from 'pino';
import type { AccountRuntime } from '../account/account.runtime.js';
import { ACCOUNT_RUNTIME } from '../account/tokens.js';
import type { FileStoreHolder } from '../application/file-store.provider.js';
import { RETRY_SECONDS } from '../application/file-upload.js';
import { OFFICIAL_PDF_STORE } from '../official-pdf/tokens.js';
import { areaNameReader } from './area-names.js';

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

/** The result of 1 load. */
interface Loaded {
  facts: PublicAdvertisementFacts[];
  /** The object key of the public PDF of a drive, by the drive code. */
  pdfKeys: ReadonlyMap<string, string>;
}

/** R1-131: the answer of the PDF route. */
export interface PublicPdfLink {
  url: string;
  expiresAt: string;
}

interface CachedFacts extends Loaded {
  /** The service clock at the start of the load. */
  loadedAtMs: number;
}

/** 1 published version. */
interface ReadVersion {
  facts: DriveFacts;
  rules: RuleConfig;
  newVersionAt: string | null;
  firstLiveAt: Date;
}

@Injectable()
export class PublicDrivesService {
  private cached: CachedFacts | null = null;
  private loading: Promise<Loaded> | null = null;
  /** The reads that did not end. Each has 1 connection. */
  private reads = 0;

  constructor(
    @Inject(ACCOUNT_RUNTIME) private readonly runtime: AccountRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(OFFICIAL_PDF_STORE) private readonly files: FileStoreHolder,
  ) {}

  /** Throws CodedHttpException (429), BadRequestException (no address) and 500. */
  async list(req: Request): Promise<PublicDrivesResponse> {
    const { facts, now } = await this.factsFor(req);
    return { now: now.toISOString(), drives: publicDrivesAt(facts, now) };
  }

  /** R1-103: each published drive, also a closed one. Throws as `list`. */
  async advertisements(req: Request): Promise<PublicAdvertisementsResponse> {
    const { facts, now } = await this.factsFor(req);
    return { now: now.toISOString(), advertisements: facts };
  }

  /** R1-131: a short link to the public PDF. Throws as `list`, 404 with no PDF, and 503. */
  async officialPdfLink(req: Request, driveCode: string): Promise<PublicPdfLink> {
    const { pdfKeys } = await this.factsFor(req);
    const key = pdfKeys.get(driveCode);
    if (key === undefined) throw new CodedHttpException(404, 'file_not_found');
    try {
      const signed = await this.files.get().store.presignGet(key, {
        attachment: true,
        fileName: `${driveCode}.pdf`,
        contentType: 'application/pdf',
      });
      return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
    } catch (error) {
      if (!(error instanceof FileStorageError || error instanceof ConfigError)) throw error;
      const settings = error instanceof ConfigError ? { settings: [...error.variables] } : {};
      this.logger.warn(
        {
          event: 'public_pdf_storage_unavailable',
          ...errorFields(error),
          ...settings,
          requestId: requestIdOf(req),
        },
        'public official PDF: file storage unavailable',
      );
      throw new CodedHttpException(503, 'storage_unavailable', {
        retryAfterSeconds: RETRY_SECONDS,
      });
    }
  }

  /** The next request loads the facts again. For tests: no route calls it. */
  clearCache(): void {
    this.cached = null;
  }

  private async factsFor(req: Request): Promise<Loaded & { now: Date }> {
    const requestId = requestIdOf(req);
    await this.takeLimit(clientIpOf(req), requestId);
    const { facts, pdfKeys } = await this.facts(requestId);
    return { facts, pdfKeys, now: this.runtime.now() };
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

  private async facts(requestId: string | null): Promise<Loaded> {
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
  private youngerThan(limitMs: number): Loaded | null {
    if (this.cached === null) return null;
    const ageMs = this.runtime.now().getTime() - this.cached.loadedAtMs;
    return ageMs >= 0 && ageMs < limitMs ? this.cached : null;
  }

  private async load(requestId: string | null): Promise<Loaded> {
    const loadedAtMs = this.runtime.now().getTime();
    try {
      const loaded = await within(LOAD_MS, this.read(requestId));
      this.cached = { ...loaded, loadedAtMs };
      return loaded;
    } catch (error) {
      this.logger.error(
        { event: 'public_drives_load_failed', ...errorFields(error), requestId },
        'public drives load failed',
      );
      throw error;
    }
  }

  private async read(requestId: string | null): Promise<Loaded> {
    if (this.reads >= MAX_READS) throw new Error('too_many_reads');
    this.reads += 1;
    try {
      const { db } = this.runtime;
      const { versions, pdfs } = await withStatementLimit(db, STATEMENT_MS, async (trx) => ({
        versions: await this.readVersions(trx, requestId),
        pdfs: await listPublicPdfs(trx),
      }));
      const areaNames = await this.areaNames(versions, requestId);
      return this.loadedOf(versions, pdfs, areaNames, requestId);
    } finally {
      this.reads -= 1;
    }
  }

  /** Each readable version. Throws when drives are published and none is readable. */
  private async readVersions(
    db: AccountRuntime['db'],
    requestId: string | null,
  ): Promise<ReadVersion[]> {
    const drives = await listPublicDrives(db);
    const versions: ReadVersion[] = [];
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
      const { firstLiveAt } = drive;
      versions.push({ facts: read.facts, rules: read.rules, newVersionAt, firstLiveAt });
    }
    if (versions.length === 0 && drives.length > 0) throw new Error('no_readable_drive');
    return versions;
  }

  private loadedOf(
    versions: readonly ReadVersion[],
    pdfs: readonly PublicPdf[],
    areaNames: AreaNames | undefined,
    requestId: string | null,
  ): Loaded {
    const pdfKeys = new Map<string, string>();
    const advertisements = versions.map(({ facts, rules, newVersionAt, firstLiveAt }) => {
      const { driveCode } = facts;
      // Only a drive with a published version shows its PDF.
      const pdf = pdfs.find((one) => one.driveCode === driveCode);
      if (pdf !== undefined) pdfKeys.set(driveCode, pdf.objectKey);
      const officialPdf =
        pdf === undefined
          ? null
          : {
              sizeBytes: pdf.sizeBytes,
              // An approval before the first publication shows nothing to a visitor.
              publishedAt: (pdf.publishedAt > firstLiveAt
                ? pdf.publishedAt
                : firstLiveAt
              ).toISOString(),
            };
      const result = publicAdvertisementOf(facts, rules, newVersionAt, areaNames, officialPdf);
      for (const { id, cause } of result.leftOut) {
        this.logger.warn(
          { event: 'public_rule_text_missing', driveCode, ruleId: id, cause, requestId },
          'public rule text missing',
        );
      }
      return result.advertisement;
    });
    return { facts: advertisements, pdfKeys };
  }

  /**
   * The names of the places, when a drive has a rule on an area. An error does not stop the list:
   * the rules on an area are left out. It has its own transaction: after an error, a transaction
   * cannot end well.
   */
  private async areaNames(
    versions: readonly ReadVersion[],
    requestId: string | null,
  ): Promise<AreaNames | undefined> {
    const withArea = versions.find(({ rules }) => (rules.profileAreas ?? []).length > 0);
    if (withArea === undefined) return undefined;
    try {
      return await withStatementLimit(this.runtime.db, STATEMENT_MS, (trx) =>
        areaNameReader(trx).namesFor(withArea.rules),
      );
    } catch (error) {
      this.logger.warn(
        { event: 'public_area_names_failed', ...errorFields(error), requestId },
        'public area names failed',
      );
      return undefined;
    }
  }
}
