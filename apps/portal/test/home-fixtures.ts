// The views of the home page for its unit tests (R1-97): the D4 drives and the test drives of the
// test-case file at a clock.
import { noticesOf, publicDrivesAt, type PublicDriveFacts } from '@prb/eligibility';
import type { PublicDrivesView } from '../lib/public-drives.server.js';
import { D4, publicFacts } from './public-drives-fixtures.js';

/** 0 open and 3 upcoming, 3 open, 2 open drives of D4. */
export const C0U = '2024-02-20T06:30:00.000Z';
export const C3 = '2024-03-10T06:30:00.000Z';
export const C2 = '2024-04-01T06:30:00.000Z';
/** 0 open drives of D4, and t_edit is in its edit window. */
export const CE = '2024-04-10T06:30:00.000Z';

export const D4_FACTS = D4.map(publicFacts);

/** A changed copy of wbp_cons_2024. */
export function testDrive(code: string, changes: Partial<PublicDriveFacts>): PublicDriveFacts {
  return {
    ...publicFacts('wbp_cons_2024'),
    driveCode: code,
    names: { en: `Drive ${code}`, bn: 'পরীক্ষার বিজ্ঞপ্তি' },
    ...changes,
  };
}

export const T_EDIT = testDrive('t_edit', {
  editWindow: {
    opensAt: '2024-04-08T00:00:00+05:30',
    closesAt: '2024-04-14T23:59:59+05:30',
    opensAtInstant: '2024-04-07T18:30:00.000Z',
    closesAtInstant: '2024-04-14T18:29:59.000Z',
  },
});
export const T_FREE = testDrive('t_free', { fee: { minPaise: 0, maxPaise: 0 } });
export const T_ONE = testDrive('t_one', { fee: { minPaise: 17_000, maxPaise: 17_000 } });
export const T_UP = testDrive('t_up', {
  uploads: {
    photo: {
      contentTypes: ['image/jpeg'],
      minBytes: 20 * 1024,
      maxBytes: 100 * 1024,
      widthPx: 200,
      heightPx: 230,
    },
    signature: {
      contentTypes: ['image/jpeg'],
      minBytes: 10 * 1024,
      maxBytes: 40 * 1024,
      widthPx: 300,
      heightPx: 80,
    },
    documents: [{ contentTypes: ['application/pdf'], minBytes: 50 * 1024, maxBytes: 500 * 1024 }],
  },
});

/** What loadPublicDrives gives for the drives at the clock. */
export function viewAt(clock: string, facts: readonly PublicDriveFacts[]): PublicDrivesView {
  const now = new Date(clock);
  const drives = publicDrivesAt(facts, now);
  return { status: 'ok', nowMs: now.getTime(), drives, notices: noticesOf(drives, now) };
}
