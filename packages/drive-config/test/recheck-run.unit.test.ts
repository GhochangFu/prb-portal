// Unit tests of the re-check through the application port (R1-92, TC-R1-92-20 to TC-R1-92-28): no
// database. The configurations are copies of the committed version 1 of `kp_cons_2024` with other
// fees and dates. All applications are invented.
import { loadDriveConfigText } from '@prb/drives';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MARK_CHUNK,
  RecheckApplicationUnreadable,
  RecheckPairRefused,
  RecheckPortInvalid,
  RecheckSourceUnavailable,
  RecheckStopped,
  RecheckVersionUnreadable,
  collectLate,
  collectRecheck,
  readMarker,
} from '../src/publish-entry.js';
import type {
  LateRun,
  LoadedDriveConfig,
  RecheckEntry,
  RecheckRun,
  SourceRow,
} from '../src/publish-entry.js';
import { chunkSum, markOf, totalsOf } from '../src/publish/recheck-marks.js';
import {
  CODE,
  editedVersionFiles,
  fakeApplicationSource,
  recheckTestApplications,
  setFullFee,
} from '../src/test-support/index.js';
import type { FakeApplication, FakeApplicationSource } from '../src/test-support/index.js';
import { REPO_DRIVES_ROOT } from './support/trees.js';

/** A version with another full fee (paise) and another last date. */
function versionWith(version: number, fee: number, closesAt?: string): LoadedDriveConfig {
  const { config } = editedVersionFiles({
    root: REPO_DRIVES_ROOT,
    driveCode: CODE,
    version,
    edit: (content) => {
      setFullFee(content, fee);
      if (closesAt !== undefined) content.closesAt = closesAt;
    },
  });
  const loaded = loadDriveConfigText(new TextDecoder().decode(config));
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
  return loaded;
}

const V1 = versionWith(1, 15000);
const V2 = versionWith(2, 16000);
const V3 = versionWith(3, 17000);
const V4 = versionWith(4, 18000);
const LOADED = new Map([V1, V2, V3, V4].map((config) => [config.facts.version, config]));

let source: FakeApplicationSource;

function first(): FakeApplication {
  const [application] = recheckTestApplications();
  if (application === undefined) throw new Error('no application');
  return application;
}

/** `count` copies of 1 eligible application, with the row IDs 1 to `count`. */
function copies(count: number, more: Partial<FakeApplication> = {}): FakeApplication[] {
  return Array.from({ length: count }, (_, index) => ({
    ...first(),
    ...more,
    id: index + 1,
    applicationId: `C-${String(index + 1).padStart(6, '0')}`,
  }));
}

interface Collected {
  run: RecheckRun;
  groups: number[];
  entries: RecheckEntry[];
}

async function collect(
  oldConfig: LoadedDriveConfig,
  newConfig: LoadedDriveConfig,
  more: Partial<Parameters<typeof collectRecheck>[1]> = {},
): Promise<Collected> {
  const groups: number[] = [];
  const entries: RecheckEntry[] = [];
  const run = await collectRecheck(source, {
    driveCode: CODE,
    oldConfig,
    newConfig,
    configOf: (version) => Promise.resolve(LOADED.get(version) ?? null),
    emit: (group) => {
      groups.push(group.length);
      entries.push(...group);
      return Promise.resolve();
    },
    ...more,
  });
  return { run, groups, entries: [...entries, ...run.rest] };
}

function late(run: RecheckRun, more: { limit?: number; until?: number } = {}) {
  return collectLate(source, {
    driveCode: CODE,
    oldConfig: V1,
    newConfig: V2,
    configOf: (version) => Promise.resolve(LOADED.get(version) ?? null),
    stored: run.marks,
    limit: 20_000,
    until: Date.now() + 5_000,
    ...more,
  });
}

function some(result: LateRun | 'too_many'): LateRun {
  if (result === 'too_many') throw new Error('too many');
  return result;
}

beforeEach(() => {
  source = fakeApplicationSource();
});

describe('a complete run', () => {
  it('TC-R1-92-20 each application is compared with its own version', async () => {
    source.set(CODE, [
      { ...first(), applicationId: 'A-1', configVersion: 1 },
      { ...first(), applicationId: 'A-2', configVersion: 2 },
      { ...first(), applicationId: 'A-3', configVersion: 3 },
    ]);
    const { run, entries } = await collect(V3, V4);
    expect(totalsOf(run.marks)).toMatchObject({ total: 3, cancelled: 0 });
    expect(
      entries.map((entry) => [
        entry.applicationId,
        entry.kind === 'fee_change' ? entry.differencePaise : null,
      ]),
    ).toStrictEqual([
      ['A-1', 3000],
      ['A-2', 2000],
      ['A-3', 1000],
    ]);
  });

  it('TC-R1-92-21 pages with a cursor, and the cancelled ones are counted, not checked', async () => {
    const list = copies(2500).map((application, index) =>
      index % 100 === 0 ? { ...application, cancelled: true, mark: 2 } : application,
    );
    source.set(CODE, list);
    const progress: number[] = [];
    const { run, entries } = await collect(V1, V2, { onProgress: (read) => progress.push(read) });
    expect(source.calls.map((call) => call.afterId)).toStrictEqual([0, 1000, 2000, 2500]);
    expect(source.calls.every((call) => call.limit === 1000)).toBe(true);
    expect(totalsOf(run.marks)).toStrictEqual({
      total: 2500,
      cancelled: 25,
      undecided: 0,
      sum: 2525,
    });
    // Each checked application has a fee difference; no cancelled one has an entry.
    expect(entries).toHaveLength(2475);
    expect(progress).toStrictEqual([1000, 2000, 2500]);
    expect(await readMarker(source, CODE, 2)).toStrictEqual({ count: 2500, sum: 2525 });
  });

  it('TC-R1-92-22 the entries go out in groups of at most 1000', async () => {
    source.set(CODE, copies(2500));
    const { run, groups, entries } = await collect(V1, V2);
    expect(groups).toStrictEqual([1000, 1000]);
    expect(run.rest).toHaveLength(500);
    expect(new Set(entries.map((entry) => entry.applicationId)).size).toBe(2500);
  });

  it('TC-R1-92-25 a source that fails or breaks its contract', async () => {
    source.set(CODE, copies(3));
    source.failNext(1);
    const failed = await collect(V1, V2).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(RecheckSourceUnavailable);
    expect((failed as Error).message).toBe('recheck_source_unavailable');
    expect((failed as Error).cause).toBeUndefined();

    const [row] = await source.page(CODE, { afterId: 0, limit: 1 });
    if (row === undefined) throw new Error('no row');
    const bad: unknown[] = [
      null,
      [null],
      [{ ...row, id: 2 }, row],
      [row, row],
      Array.from({ length: 1001 }, (_, index) => ({ ...row, id: index + 1 })),
      [{ ...row, id: '1' }],
      [{ ...row, applicationId: '' }],
      [{ ...row, applicationId: "x'--" }],
      [{ ...row, status: 'sent' }],
      [{ ...row, channel: 'post' }],
      [{ ...row, mark: 0 }],
      [{ ...row, mark: 16 }],
      [{ ...row, cancelled: 'no' }],
      [{ ...row, at: new Date(Number.NaN) }],
      [{ ...row, valuesFor: null }],
      // The version of an application is older than the new version.
      [{ ...row, configVersion: 2 }],
      [{ ...row, configVersion: 0 }],
    ];
    for (const page of bad) {
      source.override(() => Promise.resolve(page as SourceRow[]));
      await expect(collect(V1, V2), JSON.stringify(page).slice(0, 80)).rejects.toBeInstanceOf(
        RecheckPortInvalid,
      );
    }
    source.override(null);
    await expect(collect(V2, V1)).rejects.toBeInstanceOf(RecheckPairRefused);
  });

  it('TC-R1-92-26 a version or a row that cannot be read', async () => {
    source.set(CODE, [{ ...first(), configVersion: 2 }]);
    await expect(collect(V3, V4, { configOf: () => Promise.resolve(null) })).rejects.toBeInstanceOf(
      RecheckVersionUnreadable,
    );

    source.set(
      CODE,
      copies(2500).map((application) =>
        application.id === 7 || application.id === 2400
          ? { ...application, readable: false }
          : application,
      ),
    );
    source.calls.length = 0;
    const failed = await collect(V1, V2).catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(RecheckApplicationUnreadable);
    expect(failed).toMatchObject({ rowIds: [7, 2400], count: 2 });
    // The run read all pages before it failed.
    expect(source.calls).toHaveLength(4);
    // It wrote no entries after the first bad row.
    let written = 0;
    await expect(
      collect(V1, V2, {
        emit: (entries) => {
          written += entries.length;
          return Promise.resolve();
        },
      }),
    ).rejects.toBeInstanceOf(RecheckApplicationUnreadable);
    expect(written).toBe(0);

    // Row values that throw: also a row that cannot be read, with no text of the error.
    source.set(CODE, copies(1));
    const [row] = await source.page(CODE, { afterId: 0, limit: 1 });
    source.override((_drive, { afterId }) =>
      Promise.resolve(
        row === undefined || afterId > 0
          ? []
          : [
              {
                ...row,
                valuesFor: () => {
                  throw new Error('a value');
                },
              },
            ],
      ),
    );
    const thrown = await collect(V1, V2).catch((error: unknown) => error);
    expect(thrown).toMatchObject({ rowIds: [1], count: 1 });
    expect((thrown as Error).message).not.toContain('a value');
  });

  it('TC-R1-92-26 (stop) the signal of the caller ends the run', async () => {
    source.set(CODE, copies(2500));
    const stop = new AbortController();
    const running = collect(V1, V2, {
      signal: stop.signal,
      onProgress: () => {
        stop.abort();
      },
    });
    await expect(running).rejects.toBeInstanceOf(RecheckStopped);
    expect(source.calls).toHaveLength(1);
  });

  it('TC-R1-92-28 the day of an application after the last date of its own version', async () => {
    const own = versionWith(1, 15000, '2024-03-10T23:59:59+05:30');
    const published = versionWith(2, 15000, '2024-03-29T23:59:59+05:30');
    const next = versionWith(3, 15000, '2024-03-15T23:59:59+05:30');
    const days: (string | undefined)[] = [];
    source.set(CODE, copies(1));
    const [row] = await source.page(CODE, { afterId: 0, limit: 1 });
    if (row === undefined) throw new Error('no row');
    source.override((_drive, { afterId }) =>
      Promise.resolve(
        afterId > 0
          ? []
          : [
              {
                ...row,
                at: new Date('2024-03-20T10:00:00.000Z'),
                valuesFor: (_own, _target, day) => {
                  days.push(day);
                  return first().values;
                },
              },
            ],
      ),
    );
    await collect(published, next, { configOf: () => Promise.resolve(own) });
    // Before: the day of the submit, which the longer window accepted. After: the new last date.
    expect(days).toStrictEqual(['2024-03-20', '2024-03-15']);
  });
});

describe('the late applications of a list', () => {
  /** A list of 2500 applications. */
  async function list(): Promise<{ apps: FakeApplication[]; run: RecheckRun; sum: number }> {
    // The row ID 2 is free: its transaction is not complete yet.
    const apps = copies(2500).filter((application) => application.id !== 2);
    source.set(CODE, apps);
    const { run } = await collect(V1, V2);
    return { apps, run, sum: totalsOf(run.marks).sum };
  }
  const change = (apps: FakeApplication[], id: number, more: Partial<FakeApplication>) =>
    apps.map((application) => (application.id === id ? { ...application, ...more } : application));
  const added = (id: number, more: Partial<FakeApplication> = {}): FakeApplication => ({
    ...first(),
    ...more,
    id,
    applicationId: `N-${String(id)}`,
  });

  it('TC-R1-92-23 each change changes the sum, and only the changed ones are found', async () => {
    const cases: [string, (apps: FakeApplication[]) => FakeApplication[], string[]][] = [
      ['a submit', (apps) => [...apps, added(2501)], ['N-2501']],
      ['an edit', (apps) => change(apps, 1500, { mark: 2 }), ['C-001500']],
      ['a cancel', (apps) => change(apps, 3, { mark: 2, cancelled: true }), ['C-000003']],
      [
        'a submit and a cancel',
        (apps) => [...change(apps, 3, { mark: 2, cancelled: true }), added(5000)],
        ['C-000003', 'N-5000'],
      ],
      ['a low ID that commits late', (apps) => [...apps, added(2)], ['N-2']],
    ];
    for (const [label, edit, changed] of cases) {
      const { apps, run, sum } = await list();
      source.set(CODE, edit(apps));
      expect((await readMarker(source, CODE, 2)).sum, label).toBeGreaterThan(sum);
      const found = some(await late(run));
      expect(found.changed, label).toStrictEqual(changed);
      // The new bytes are those of a new complete run, and the stored bytes did not change.
      expect(totalsOf(found.marks), label).toStrictEqual(
        totalsOf((await collect(V1, V2)).run.marks),
      );
      expect(totalsOf(run.marks).sum, label).toBe(sum);
    }
  });

  it('TC-R1-92-24 no change of a mark: nothing is late', async () => {
    const { apps, run, sum } = await list();
    // A payment or a hold changes no answer, so the port gives the same mark.
    source.set(CODE, [...apps]);
    source.rowCalls.length = 0;
    expect(await readMarker(source, CODE, 2)).toStrictEqual({ count: 2499, sum });
    const found = some(await late(run));
    expect(found).toMatchObject({ changed: [], entries: [], chunks: [] });
    expect(source.rowCalls).toStrictEqual([]);
    expect(source.markCalls).toStrictEqual([]);
  });

  it('TC-R1-92-27 only the changed applications are read, up to a limit and a time', async () => {
    const apps = copies(30_000);
    source.set(CODE, apps);
    const { run } = await collect(V1, V2);
    const ids = Array.from({ length: 300 }, (_, index) => index * 100 + 1);
    const wanted = new Set(ids);
    source.set(
      CODE,
      apps.map((application) =>
        wanted.has(application.id ?? 0) ? { ...application, mark: 2 } : application,
      ),
    );
    source.calls.length = 0;
    const found = some(await late(run));
    expect(source.rowCalls).toStrictEqual([ids]);
    expect(source.calls).toStrictEqual([]);
    expect(found.changed).toHaveLength(300);
    expect(found.chunks).toHaveLength(30_000 / MARK_CHUNK);
    expect(markOf(found.marks, 101)).toBe(2);
    expect(chunkSum(found.marks.get(0))).toBe(1010);

    expect(await late(run, { limit: 299 })).toBe('too_many');
    expect(some(await late(run, { limit: 300 })).changed).toHaveLength(300);
    expect(await late(run, { until: Date.now() - 1 })).toBe('too_many');
    // A read that gives no answer ends at the time limit too.
    vi.spyOn(source, 'sums').mockReturnValueOnce(new Promise(() => undefined));
    expect(await late(run, { until: Date.now() + 50 })).toBe('too_many');
  });

  it('TC-R1-92-27 (failures) a late check has the failures of a run', async () => {
    const { apps, run } = await list();
    source.set(CODE, change(apps, 5, { mark: 2, readable: false }));
    await expect(late(run)).rejects.toBeInstanceOf(RecheckApplicationUnreadable);
    source.failNext(1);
    await expect(late(run)).rejects.toBeInstanceOf(RecheckSourceUnavailable);
    // The port names a changed row and does not give it.
    vi.spyOn(source, 'rows').mockResolvedValueOnce([]);
    await expect(late(run)).rejects.toBeInstanceOf(RecheckPortInvalid);
  });
});
