// The re-check of the submitted applications of a drive for a corrigendum, through the application
// port (R1-29, R1-92, design §8.4 corrigendum point 2). It has no database and no HTTP, so a worker
// job can call it too. It keeps 1 page, 1 group of entries and 1 byte for each application. It keeps
// no value of an application after a page, and no error holds one.
import { setImmediate } from 'node:timers/promises';
import { latestDayOf, recheckApplications } from '@prb/drives';
import type { RecheckApplication } from '@prb/drives';
import { MARK_CHUNK, MAX_MARK, chunkSum, isUndecided, setMark } from './recheck-marks.js';
import type { MarkBytes } from './recheck-marks.js';
import type {
  ApplicationSource,
  LateRun,
  LoadedDriveConfig,
  RecheckEntry,
  RecheckMarker,
  RecheckRun,
  SourceRow,
} from './types.js';

/** The count of applications of 1 page of the port. */
export const RECHECK_PAGE_SIZE = 1000;
/** The most entries of 1 call of `emit`. */
export const RECHECK_GROUP_SIZE = 1000;
/** The engine checks this count of applications, then the event loop runs other work. */
const ENGINE_BATCH = 100;
/** The most row IDs that RecheckApplicationUnreadable names. */
const NAMED_ROWS = 20;

const APPLICATION_ID = /^[A-Za-z0-9-]{1,40}$/;
const STATUSES: readonly unknown[] = ['draft', 'submitted'];
const CHANNELS: readonly unknown[] = ['online', 'esahaj'];

/** The port broke its contract (a page that is too long, a bad entry or a bad order). */
export class RecheckPortInvalid extends Error {
  constructor() {
    super('recheck_port_invalid');
    this.name = 'RecheckPortInvalid';
  }
}

/** The port threw. The message holds no text of the error of the port. */
export class RecheckSourceUnavailable extends Error {
  constructor() {
    super('recheck_source_unavailable');
    this.name = 'RecheckSourceUnavailable';
  }
}

/** recheckApplications refused the pair of configurations. The message is fixed. */
export class RecheckPairRefused extends Error {
  constructor() {
    super('recheck_pair_refused');
    this.name = 'RecheckPairRefused';
  }
}

/** The configuration of an older version cannot be loaded. */
export class RecheckVersionUnreadable extends Error {
  constructor(readonly version: number) {
    super('recheck_version_unreadable');
    this.name = 'RecheckVersionUnreadable';
  }
}

/** Some applications cannot be read, so the list would have a hole. Only row IDs, no value. */
export class RecheckApplicationUnreadable extends Error {
  constructor(
    /** The first row IDs (at most 20). */
    readonly rowIds: readonly number[],
    readonly count: number,
  ) {
    super('recheck_application_unreadable');
    this.name = 'RecheckApplicationUnreadable';
  }
}

/** The caller stopped the run with its signal. */
export class RecheckStopped extends Error {
  constructor() {
    super('recheck_stopped');
    this.name = 'RecheckStopped';
  }
}

/** The configurations of a re-check. */
export interface RecheckConfigs {
  driveCode: string;
  /** The published version. */
  oldConfig: LoadedDriveConfig;
  newConfig: LoadedDriveConfig;
  /** An older version of the drive. `null`: it cannot be loaded. */
  configOf: (version: number) => Promise<LoadedDriveConfig | null>;
}

function isCount(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}

function isRow(entry: unknown, below: number): entry is SourceRow {
  if (typeof entry !== 'object' || entry === null) {
    return false;
  }
  const row = entry as Record<string, unknown>;
  return (
    isCount(row.id, 1) &&
    typeof row.applicationId === 'string' &&
    APPLICATION_ID.test(row.applicationId) &&
    STATUSES.includes(row.status) &&
    CHANNELS.includes(row.channel) &&
    isCount(row.configVersion, 1) &&
    row.configVersion < below &&
    isCount(row.mark, 1) &&
    row.mark <= MAX_MARK &&
    typeof row.cancelled === 'boolean' &&
    (row.at === null || (row.at instanceof Date && !Number.isNaN(row.at.getTime()))) &&
    typeof row.valuesFor === 'function'
  );
}

/** Calls the port. Its error stays here: it can hold a value or the name of a server. */
async function read<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new RecheckSourceUnavailable();
  }
}

/** The rows of the port after their checks: each ID is higher than the ID before it. */
function checkedRows(rows: unknown, afterId: number, limit: number, below: number): SourceRow[] {
  if (!Array.isArray(rows) || rows.length > limit) {
    throw new RecheckPortInvalid();
  }
  let previous = afterId;
  for (const row of rows) {
    if (!isRow(row, below) || row.id <= previous) {
      throw new RecheckPortInvalid();
    }
    previous = row.id;
  }
  return rows as SourceRow[];
}

/** The last day of a date in the version of the application, before and after the corrigendum. */
function daysOf(
  row: SourceRow,
  own: LoadedDriveConfig,
  configs: RecheckConfigs,
): { before: string | undefined; after: string | undefined } {
  if (row.at === null) {
    return { before: undefined, after: undefined };
  }
  // The submit used the last date of the version that was published at that time. It is not known
  // here: the later of the 2 last dates refuses no date that the submit accepted.
  const closes = [own.facts.closesAtInstant, configs.oldConfig.facts.closesAtInstant].sort(
    (a, b) => Date.parse(b) - Date.parse(a),
  )[0];
  return {
    before: latestDayOf({ closesAtInstant: closes ?? own.facts.closesAtInstant }, row.at),
    after: latestDayOf(configs.newConfig.facts, row.at),
  };
}

/** The application for the engine, or null when the row cannot be read. */
function applicationOf(
  row: SourceRow,
  own: LoadedDriveConfig,
  configs: RecheckConfigs,
): RecheckApplication | null {
  const { before, after } = daysOf(row, own, configs);
  let values: Record<string, unknown> | null;
  let newValues: Record<string, unknown> | null;
  try {
    values = row.valuesFor(own, own, before);
    newValues = row.valuesFor(own, configs.newConfig, after);
  } catch {
    return null;
  }
  if (values === null || newValues === null) {
    return null;
  }
  return {
    applicationId: row.applicationId,
    status: row.status,
    configVersion: row.configVersion,
    channel: row.channel,
    values,
    newValues,
    ...(before === undefined ? {} : { day: before }),
    ...(after === undefined ? {} : { newDay: after }),
  };
}

/** Checks applications, each from its own version to the new one, and keeps their marks. */
class Checker {
  private readonly loaded = new Map<number, LoadedDriveConfig>();
  private readonly badRows: number[] = [];
  private badCount = 0;

  constructor(
    private readonly configs: RecheckConfigs,
    private readonly marks: MarkBytes,
  ) {
    const { oldConfig, newConfig } = configs;
    // The check of the pair before the first page.
    if (!recheckApplications(oldConfig, newConfig, []).ok) {
      throw new RecheckPairRefused();
    }
    this.loaded.set(oldConfig.facts.version, oldConfig);
  }

  private async versionOf(version: number): Promise<LoadedDriveConfig> {
    const known = this.loaded.get(version);
    if (known !== undefined) {
      return known;
    }
    const config = await this.configs.configOf(version);
    if (config === null) {
      throw new RecheckVersionUnreadable(version);
    }
    this.loaded.set(version, config);
    return config;
  }

  async check(rows: readonly SourceRow[]): Promise<RecheckEntry[]> {
    const entries: RecheckEntry[] = [];
    for (let start = 0; start < rows.length; start += ENGINE_BATCH) {
      entries.push(...(await this.batch(rows.slice(start, start + ENGINE_BATCH))));
      await setImmediate();
    }
    return entries;
  }

  private async batch(rows: readonly SourceRow[]): Promise<RecheckEntry[]> {
    const byVersion = new Map<number, RecheckApplication[]>();
    for (const row of rows) {
      const list = byVersion.get(row.configVersion) ?? [];
      byVersion.set(row.configVersion, list);
      if (row.cancelled) continue;
      const application = applicationOf(row, await this.versionOf(row.configVersion), this.configs);
      if (application === null) {
        this.badCount += 1;
        if (this.badRows.length < NAMED_ROWS) this.badRows.push(row.id);
        continue;
      }
      list.push(application);
    }
    const entries: RecheckEntry[] = [];
    const undecided = new Set<string>();
    for (const [version, applications] of byVersion) {
      if (applications.length === 0) continue;
      const own = await this.versionOf(version);
      const result = recheckApplications(own, this.configs.newConfig, applications);
      if (!result.ok) {
        throw new RecheckPairRefused();
      }
      for (const id of result.undecided) undecided.add(id);
      for (const entry of result.notEligible) entries.push({ kind: 'not_eligible', ...entry });
      for (const entry of result.feeChanges) entries.push({ kind: 'fee_change', ...entry });
    }
    for (const row of rows) {
      setMark(this.marks, row.id, {
        mark: row.mark,
        undecided: undecided.has(row.applicationId),
        cancelled: row.cancelled,
      });
    }
    return entries;
  }

  get failed(): boolean {
    return this.badCount > 0;
  }

  /** The reading goes to the end, so 1 run names the bad rows. Then it fails: no list has a hole. */
  end(): void {
    if (this.badCount > 0) {
      throw new RecheckApplicationUnreadable(this.badRows, this.badCount);
    }
  }
}

/**
 * The re-check of all submitted applications of a drive, each from its own version to the new
 * version. `emit` gets the entries in groups of RECHECK_GROUP_SIZE; the last group is in `rest`.
 * `onProgress` gets the count of the applications that were read. Each failure is an error of this
 * file, and then no list exists.
 */
export async function collectRecheck(
  source: ApplicationSource,
  input: RecheckConfigs & {
    emit: (entries: readonly RecheckEntry[]) => Promise<void>;
    signal?: AbortSignal;
    onProgress?: (read: number) => void;
  },
): Promise<RecheckRun> {
  const marks: MarkBytes = new Map();
  const checker = new Checker(input, marks);
  const { driveCode, newConfig } = input;
  let rest: RecheckEntry[] = [];
  let count = 0;
  let afterId = 0;
  for (;;) {
    if (input.signal?.aborted === true) {
      throw new RecheckStopped();
    }
    const page = checkedRows(
      await read(() => source.page(driveCode, { afterId, limit: RECHECK_PAGE_SIZE })),
      afterId,
      RECHECK_PAGE_SIZE,
      newConfig.facts.version,
    );
    const last = page.at(-1);
    if (last === undefined) {
      break;
    }
    rest.push(...(await checker.check(page)));
    // A run with a bad row fails at its end, so it writes no more entries.
    if (checker.failed) rest = [];
    while (rest.length > RECHECK_GROUP_SIZE) {
      await input.emit(rest.slice(0, RECHECK_GROUP_SIZE));
      rest = rest.slice(RECHECK_GROUP_SIZE);
    }
    count += page.length;
    input.onProgress?.(count);
    afterId = last.id;
  }
  checker.end();
  return { marks, rest };
}

/** The marker of the applications now that a version below `below` accepted. */
export async function readMarker(
  source: ApplicationSource,
  driveCode: string,
  below: number,
  maxMs?: number,
): Promise<RecheckMarker> {
  const { count, sums } = await read(() => source.sums(driveCode, below, maxMs));
  let sum = 0;
  for (const part of sums.values()) {
    sum += part;
  }
  return { count, sum };
}

/** The time of the late check ended. */
class TooLate extends Error {}

/**
 * The late applications of a list: each one that was submitted, edited or cancelled after the list
 * read it. It reads only the chunks whose sum changed, and then only the applications that
 * changed. `too_many`: more than `limit` applications, or not ready at the time `until`.
 */
export async function collectLate(
  source: ApplicationSource,
  input: RecheckConfigs & { stored: MarkBytes; limit: number; until: number },
): Promise<LateRun | 'too_many'> {
  const { driveCode, newConfig, stored, limit, until } = input;
  const below = newConfig.facts.version;
  const marks: MarkBytes = new Map(stored);
  const checker = new Checker(input, marks);

  async function inTime<T>(call: () => Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const end = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => {
          reject(new TooLate());
        },
        Math.max(0, until - Date.now()),
      );
    });
    try {
      return await Promise.race([call(), end]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function late(): Promise<LateRun | 'too_many'> {
    const { sums } = await read(() => source.sums(driveCode, below));
    const chunks: number[] = [];
    for (const [chunk, sum] of [...sums].sort(([a], [b]) => a - b)) {
      if (chunkSum(stored.get(chunk)) !== sum) chunks.push(chunk);
    }
    const bytes = new Map(chunks.map((c) => [c, stored.get(c) ?? Buffer.alloc(MARK_CHUNK)]));
    const ids =
      chunks.length === 0
        ? []
        : (await read(() => source.changed(driveCode, below, bytes))).map((entry) => entry.id);
    if (ids.length > limit) return 'too_many';
    if (Date.now() > until) throw new TooLate();
    // A copy of each chunk that changes: the bytes of the stored list stay as they are.
    for (const chunk of chunks) {
      marks.set(chunk, Buffer.from(stored.get(chunk) ?? Buffer.alloc(MARK_CHUNK)));
    }
    const entries: RecheckEntry[] = [];
    const changed: string[] = [];
    let cancelled = 0;
    for (let start = 0; start < ids.length; start += RECHECK_PAGE_SIZE) {
      const part = ids.slice(start, start + RECHECK_PAGE_SIZE);
      const rows = checkedRows(
        await read(() => source.rows(driveCode, part)),
        0,
        part.length,
        below,
      );
      // No application row is ever deleted.
      if (rows.length !== part.length || rows.some((row, index) => row.id !== part[index])) {
        throw new RecheckPortInvalid();
      }
      entries.push(...(await checker.check(rows)));
      changed.push(...rows.map((row) => row.applicationId));
      cancelled += rows.filter((row) => row.cancelled).length;
      if (Date.now() > until) throw new TooLate();
    }
    checker.end();
    const undecided = ids.filter((id) => isUndecided(marks, id)).length;
    return { changed, entries, marks, chunks, undecided, cancelled };
  }

  try {
    return await inTime(late);
  } catch (error) {
    if (error instanceof TooLate) {
      return 'too_many';
    }
    throw error;
  }
}
