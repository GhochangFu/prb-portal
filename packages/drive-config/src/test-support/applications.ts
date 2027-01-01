// The application inputs of the re-check tests and a fake application port (R1-29, section
// "Shared values" of the test cases: `APPS`). For tests only.
import type { RecheckApplication } from '@prb/drives';
import { chunkOf, markOf } from '../publish/recheck-marks.js';
import type { ApplicationSource, SourceRow } from '../publish/types.js';
import { sample32 } from './versions.js';

/** 1 call of `page` of the fake port. */
export interface PageCall {
  driveCode: string;
  afterId: number;
  limit: number;
}

/** An application of the fake port: the engine input, and what the port adds (R1-92). */
export type FakeApplication = RecheckApplication &
  Partial<Pick<SourceRow, 'id' | 'mark' | 'cancelled' | 'at'>> & {
    /** `false`: the row cannot be read. */
    readable?: boolean;
  };

/** The fake port with its calls and the controls of a test. */
export type FakeApplicationSource = ApplicationSource & {
  calls: PageCall[];
  /** The IDs of each call of `rows`. */
  rowCalls: number[][];
  /** The chunks of each call of `changed`. */
  markCalls: number[][];
  /**
   * Sets the applications of a drive. An application with no `id` gets the next free row ID the
   * first time, and keeps it.
   */
  set(driveCode: string, apps: FakeApplication[]): void;
  /** The next `times` calls of the port throw. */
  failNext(times: number): void;
  /** Replaces `page` (`null`: the normal function again). The calls are recorded too. */
  override(page: ApplicationSource['page'] | null): void;
};

/** The values of `sample32()` without the key `category`. */
function withoutCategory(): Record<string, unknown> {
  return Object.fromEntries(Object.entries(sample32()).filter(([key]) => key !== 'category'));
}

function app(
  applicationId: string,
  status: RecheckApplication['status'],
  channel: RecheckApplication['channel'],
  values: Record<string, unknown>,
): RecheckApplication {
  return { applicationId, status, configVersion: 1, channel, values };
}

/** `APPS`: the applications `A-0001` to `A-0006` (a new copy for each call). */
export function recheckTestApplications(): RecheckApplication[] {
  return [
    app('A-0001', 'submitted', 'online', {
      ...sample32(),
      name_en: 'Sk. Rahaman',
      name_bn: 'শেখ রহমান',
    }),
    app('A-0002', 'submitted', 'online', { ...sample32(), category: 'C', gender: 'F' }),
    // 29 years and 6 months on 2024-01-01: eligible with maxYears 30, not with maxYears 29.
    app('A-0003', 'submitted', 'online', { ...sample32(), birth_date: '1994-06-15' }),
    // Exactly 29 years on 2024-01-01: the last allowed birth date with maxYears 29.
    app('A-0004', 'draft', 'online', { ...sample32(), birth_date: '1995-01-01' }),
    // Exactly 30 years on 2024-01-01: the last allowed birth date with maxYears 30.
    app('A-0005', 'submitted', 'esahaj', { ...sample32(), gender: 'F', birth_date: '1994-01-01' }),
    app('A-0006', 'draft', 'online', withoutCategory()),
  ];
}

/**
 * A fake application port: the applications of `set` in the order of the row ID. An unknown drive
 * has no application.
 */
export function fakeApplicationSource(
  initial: Record<string, FakeApplication[]> = {},
): FakeApplicationSource {
  const apps = new Map<string, SourceRow[]>();
  const ids = new Map<string, number>();
  let failures = 0;
  let replaced: ApplicationSource['page'] | null = null;
  const calls: PageCall[] = [];
  const rowCalls: number[][] = [];
  const markCalls: number[][] = [];

  function rowOf(driveCode: string, entry: FakeApplication): SourceRow {
    const key = `${driveCode}/${entry.applicationId}`;
    const id = entry.id ?? ids.get(key) ?? Math.max(0, ...ids.values()) + 1;
    ids.set(key, id);
    return {
      id,
      applicationId: entry.applicationId,
      status: entry.status,
      configVersion: entry.configVersion,
      channel: entry.channel,
      mark: entry.mark ?? 1,
      cancelled: entry.cancelled ?? false,
      at: entry.at ?? null,
      valuesFor: (own, target) => {
        if (entry.readable === false) return null;
        return target === own ? entry.values : (entry.newValues ?? entry.values);
      },
    };
  }

  function set(driveCode: string, list: FakeApplication[]): void {
    const rows = list.map((entry) => rowOf(driveCode, entry));
    apps.set(
      driveCode,
      rows.sort((a, b) => a.id - b.id),
    );
  }
  for (const [driveCode, list] of Object.entries(initial)) set(driveCode, list);

  function answer<T>(give: () => T): Promise<T> {
    if (failures > 0) {
      failures -= 1;
      return Promise.reject(new Error('fake application source: failure'));
    }
    return Promise.resolve(give());
  }
  const rowsOf = (driveCode: string): SourceRow[] => apps.get(driveCode) ?? [];

  return {
    calls,
    rowCalls,
    markCalls,
    set,
    failNext(times) {
      failures = times;
    },
    override(page) {
      replaced = page;
    },
    page(driveCode, options) {
      const { afterId, limit } = options;
      calls.push({ driveCode, afterId, limit });
      if (replaced !== null) {
        return replaced(driveCode, options);
      }
      return answer(() =>
        rowsOf(driveCode)
          .filter((row) => row.id > afterId)
          .slice(0, limit),
      );
    },
    rows(driveCode, wanted) {
      rowCalls.push([...wanted]);
      return answer(() => rowsOf(driveCode).filter((row) => wanted.includes(row.id)));
    },
    sums(driveCode, below) {
      return answer(() => {
        const sums = new Map<number, number>();
        const rows = rowsOf(driveCode).filter((row) => row.configVersion < below);
        for (const row of rows) {
          const chunk = chunkOf(row.id);
          sums.set(chunk, (sums.get(chunk) ?? 0) + row.mark);
        }
        return { count: rows.length, sums };
      });
    },
    changed(driveCode, below, stored) {
      markCalls.push([...stored.keys()]);
      return answer(() =>
        rowsOf(driveCode)
          .filter((row) => row.configVersion < below && stored.has(chunkOf(row.id)))
          .filter((row) => markOf(new Map(stored), row.id) !== row.mark)
          .map(({ id, mark }) => ({ id, mark })),
      );
    },
  };
}
