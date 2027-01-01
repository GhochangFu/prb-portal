// The background run of a re-check (R1-92, design §8.4 corrigendum point 2). 1,000,000 applications
// need minutes, so the publish starts the run and waits only a short time. The run has no open
// transaction while it reads: the start, each group of entries, the heartbeat and the end are short
// transactions of the central database. A failure sets the run to `failed` with a code, and then no
// list exists. A stop of the API does the same and waits for the run. When the process dies, the
// heartbeat ends, and the next publish takes its place.
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { errorFields, withAudit, withAuditContext, type AuditContext } from '@prb/audit';
import {
  RecheckApplicationUnreadable,
  RecheckPortInvalid,
  RecheckSourceUnavailable,
  RecheckStopped,
  RecheckVersionUnreadable,
  beatRecheck,
  collectRecheck,
  failRecheck,
  finishRecheck,
  readVersionConfig,
  startRecheck,
  writeRecheckItems,
  type ApplicationSource,
  type CentralTables,
  type LoadedDriveConfig,
  type PublishPlan,
  type RecheckExpectation,
  type RecheckFailure,
  type RecheckMarker,
  type Refusal,
} from '@prb/drive-config/publish';
import { LOGGER } from '@prb/http';
import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { StaffRuntime } from '../staff/staff.runtime.js';
import { STAFF_RUNTIME } from '../staff/tokens.js';

// The tables of the store as a type that $extendTables of Kysely takes (an index signature).
type Tables = { [K in keyof CentralTables]: CentralTables[K] };

const READ_COMMITTED = { isolationLevel: 'read committed' } as const;

/** What a run needs from its request. The request can end before the run. */
export interface RunInput {
  driveCode: string;
  version: number;
  plan: Extract<PublishPlan, { kind: 'corrigendum' | 'renew' }>;
  /** The applications now (readMarker). */
  marker: RecheckMarker;
  source: ApplicationSource;
  actorId: string;
  /** The actor, the object, the reason and the request ID of the audit events. */
  audit: AuditContext;
  /** The request waits for the run up to this time (Date.now()). */
  until: number;
}

/** A refusal of the store, or the end of a run. */
export type RunResult =
  | {
      ok: true;
      state: 'awaiting_recheck';
      recheck: { checked: number; notEligible: number; feeChanged: number };
    }
  | { ok: false; refusal: Refusal }
  | { ok: false; failure: RecheckFailure };

/** The store refused the end of the run: the version changed during the run. */
class EndRefused extends Error {
  constructor(readonly refusal: Refusal) {
    super('recheck_end_refused');
  }
}

/** An end that changed nothing. It rolls the transaction back, so no audit event exists. */
class NoChange extends Error {}

/**
 * The code of a failure of a re-check, and its log line. The line has no text of an error and no
 * value of an application: only codes, row IDs and counts.
 */
export function recheckFailure(
  logger: Logger,
  context: { driveCode: string; version: number; requestId: string | null },
  error: unknown,
): RecheckFailure {
  const unavailable = (failure: RecheckFailure, fields: object = {}): RecheckFailure => {
    logger.warn(
      { event: 'recheck_unavailable', ...context, failure, ...fields },
      'the re-check cannot read the applications',
    );
    return failure;
  };
  if (error instanceof RecheckSourceUnavailable) return unavailable('source_unavailable');
  if (error instanceof RecheckApplicationUnreadable) {
    const { rowIds, count } = error;
    return unavailable('application_unreadable', { rowIds, rowCount: count });
  }
  if (error instanceof RecheckVersionUnreadable) {
    return unavailable('version_unreadable', { configVersion: error.version });
  }
  if (error instanceof RecheckStopped) return unavailable('interrupted');
  if (error instanceof EndRefused) return unavailable('version_changed');
  if (error instanceof RecheckPortInvalid) {
    logger.error(
      { event: 'recheck_port_invalid', ...context },
      'application port broke its contract',
    );
    return 'internal';
  }
  logger.error(
    { event: 'recheck_failed', ...context, ...errorFields(error) },
    'the re-check failed',
  );
  return 'internal';
}

@Injectable()
export class RecheckRunner implements OnModuleDestroy {
  /** The times and the limits. A test changes them in its own app. */
  readonly settings = {
    /** The publish waits for the run for this time. The console waits 10 s for an answer. */
    waitMs: 4_000,
    heartbeatMs: 10_000,
    /** A run with no heartbeat for this time is dead. */
    deadMs: 60_000,
    /** The late check of the approval: the most applications and the most time. */
    lateLimit: 10_000,
    lateMs: 5_000,
  };
  private readonly central: Kysely<CentralTables>;
  private readonly stop = new AbortController();
  private readonly runs = new Set<Promise<RunResult>>();

  constructor(
    @Inject(STAFF_RUNTIME) private readonly runtime: StaffRuntime,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.central = runtime.db.$extendTables<Tables>();
  }

  /** Starts a run. `null`: it works longer than `until` and goes on. */
  async run(input: RunInput): Promise<RunResult | null> {
    const { driveCode, version, plan, marker, audit } = input;
    const expect: RecheckExpectation =
      plan.kind === 'renew' ? { kind: 'renew', stored: plan.stored } : { kind: 'corrigendum' };
    let runId: string;
    try {
      runId = await withAudit(
        this.central,
        { ...audit, action: 'drive_config.recheck_started', newValue: { total: marker.count } },
        async (trx) => {
          const started = await startRecheck(trx, {
            driveCode,
            version,
            expect,
            marker,
            now: this.runtime.now(),
            deadMs: this.settings.deadMs,
          });
          if (!started.ok) throw new EndRefused(started);
          return started.runId;
        },
        READ_COMMITTED,
      );
    } catch (error) {
      if (error instanceof EndRefused) return { ok: false, refusal: error.refusal };
      throw error;
    }
    const work = this.work(runId, input, expect);
    this.runs.add(work);
    void work.finally(() => this.runs.delete(work));

    let timer: NodeJS.Timeout | undefined;
    const wait = new Promise<null>((resolve) => {
      timer = setTimeout(resolve, Math.max(0, input.until - Date.now()), null);
    });
    try {
      return await Promise.race([work, wait]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** The run stops after its page, and its row is `failed` before the pools close. */
  async onModuleDestroy(): Promise<void> {
    this.stop.abort();
    await Promise.allSettled(this.runs);
  }

  // The run from the first page to its end. It never rejects.
  private async work(
    runId: string,
    input: RunInput,
    expect: RecheckExpectation,
  ): Promise<RunResult> {
    const { driveCode, version, plan, source, actorId, audit } = input;
    // The store gives false when the run is no longer running: another publish took its place.
    const lost = new AbortController();
    let checked = 0;
    const beat: { now: Promise<void> | null } = { now: null };
    const heartbeat = setInterval(() => {
      // 1 heartbeat at a time. A heartbeat that fails is not the end of the run: the next one comes.
      beat.now ??= withAuditContext(
        this.central,
        audit,
        (trx) => beatRecheck(trx, runId, checked),
        READ_COMMITTED,
      )
        .then(
          (running) => {
            if (!running) lost.abort();
          },
          () => undefined,
        )
        .finally(() => {
          beat.now = null;
        });
    }, this.settings.heartbeatMs);
    const started = this.runtime.now();
    try {
      const run = await collectRecheck(source, {
        driveCode,
        oldConfig: plan.oldConfig,
        newConfig: plan.newConfig,
        configOf: (older) => this.configOf(driveCode, older),
        signal: AbortSignal.any([this.stop.signal, lost.signal]),
        onProgress: (read) => {
          checked = read;
        },
        emit: async (entries) => {
          const running = await withAuditContext(
            this.central,
            audit,
            (trx) => writeRecheckItems(trx, runId, entries),
            READ_COMMITTED,
          );
          if (!running) throw new RecheckStopped();
        },
      });
      const end = await withAudit(
        this.central,
        {
          ...audit,
          action: 'drive_config.published',
          oldValue: {
            state: plan.kind === 'renew' ? 'awaiting_recheck' : 'approved',
            publishedVersion: plan.fromVersion,
          },
        },
        async (trx) => {
          const result = await finishRecheck(trx, {
            runId,
            driveCode,
            version,
            actorId,
            now: started,
            expect,
            run,
          });
          if (!result.ok) throw new EndRefused(result);
          return result;
        },
        {
          ...READ_COMMITTED,
          newValue: (result) => ({ state: result.state, recheck: result.recheck }),
        },
      );
      return { ok: true, state: end.state, recheck: end.recheck };
    } catch (error) {
      const requestId = audit.requestId ?? null;
      const failure = recheckFailure(this.logger, { driveCode, version, requestId }, error);
      await this.fail(runId, input, failure);
      return error instanceof EndRefused
        ? { ok: false, refusal: error.refusal }
        : { ok: false, failure };
    } finally {
      clearInterval(heartbeat);
      await beat.now;
    }
  }

  private async fail(runId: string, input: RunInput, failure: RecheckFailure): Promise<void> {
    const { driveCode, version, audit } = input;
    try {
      await withAudit(
        this.central,
        { ...audit, action: 'drive_config.recheck_failed', newValue: { failure } },
        async (trx) => {
          if (!(await failRecheck(trx, { runId, driveCode, failure }))) throw new NoChange();
        },
        READ_COMMITTED,
      );
    } catch (error) {
      if (error instanceof NoChange) return;
      // The heartbeat ends, so the run shows as interrupted.
      this.logger.error(
        { event: 'recheck_end_failed', driveCode, version, ...errorFields(error) },
        'the end of the re-check was not written',
      );
    }
  }

  /** An older version of the drive, or null when it cannot be loaded. */
  async configOf(driveCode: string, version: number): Promise<LoadedDriveConfig | null> {
    const found = await readVersionConfig(this.central, driveCode, version);
    return found.ok ? found.config : null;
  }
}
