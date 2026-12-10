// The application inputs of the re-check tests and a fake application port (R1-29, section
// "Shared values" of the test cases: `APPS`). For tests only.
import type { RecheckApplication } from '@prb/drives';
import type { ApplicationSource } from '../publish/types.js';
import { sample32 } from './versions.js';

/** 1 call of `page` of the fake port. */
export interface PageCall {
  driveCode: string;
  afterId: string | null;
  limit: number;
}

/** The fake port with its calls and the controls of a test. */
export type FakeApplicationSource = ApplicationSource & {
  calls: PageCall[];
  /** Sets the applications of a drive (in the given order: the fake does not sort them). */
  set(driveCode: string, apps: RecheckApplication[]): void;
  /** The next `times` calls of `page` throw. */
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
 * A fake application port. `page` gives the applications of the drive with an ID higher than
 * `afterId` (code units), at most `limit`, in the order that `set` gave. An unknown drive has no
 * application.
 */
export function fakeApplicationSource(
  initial: Record<string, RecheckApplication[]> = {},
): FakeApplicationSource {
  const apps = new Map<string, RecheckApplication[]>(Object.entries(initial));
  let failures = 0;
  let replaced: ApplicationSource['page'] | null = null;
  const calls: PageCall[] = [];
  return {
    calls,
    set(driveCode, list) {
      apps.set(driveCode, list);
    },
    failNext(times) {
      failures = times;
    },
    override(page) {
      replaced = page;
    },
    page(driveCode, options) {
      calls.push({ driveCode, afterId: options.afterId, limit: options.limit });
      if (replaced !== null) {
        return replaced(driveCode, options);
      }
      if (failures > 0) {
        failures -= 1;
        return Promise.reject(new Error('fake application source: failure'));
      }
      const { afterId, limit } = options;
      const list = (apps.get(driveCode) ?? []).filter(
        (entry) => afterId === null || entry.applicationId > afterId,
      );
      return Promise.resolve(list.slice(0, limit));
    },
  };
}
